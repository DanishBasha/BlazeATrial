const express = require("express");
const router = express.Router();
const authMiddleware = require("../middleware/auth");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const pdf = require("pdf-parse");
const pool = require("../config/db");
const { getEmbedding } = require("../ai/embedding");
const { generateSummary } = require("../ai/summary");

// Ensure column excluded_roles exists in documents
pool.query(`
  ALTER TABLE documents ADD COLUMN IF NOT EXISTS excluded_roles VARCHAR[] DEFAULT '{}';
`).catch(err => console.error("Failed to add excluded_roles column:", err));

// Ensure column file_size exists and migrate existing records
(async () => {
  try {
    await pool.query(`ALTER TABLE documents ADD COLUMN IF NOT EXISTS file_size INT DEFAULT 0;`);
    const { rows } = await pool.query(`SELECT id, filename FROM documents WHERE file_size = 0 OR file_size IS NULL`);
    for (let doc of rows) {
      const p = path.join(__dirname, "..", "uploads", doc.filename);
      if (fs.existsSync(p)) {
        const stats = fs.statSync(p);
        await pool.query(`UPDATE documents SET file_size = $1::integer WHERE id = $2::integer`, [stats.size, doc.id]);
      } else {
        const contentRes = await pool.query(`SELECT OCTET_LENGTH(content) as len FROM documents WHERE id = $1`, [doc.id]);
        const len = contentRes.rows[0]?.len || 0;
        await pool.query(`UPDATE documents SET file_size = $1::integer WHERE id = $2::integer`, [len, doc.id]);
      }
    }
  } catch(e) {
    console.error("Migration error:", e);
  }
})();

function splitIntoChunks(text, size = 800) {
  const chunks = [];
  for (let i = 0; i < text.length; i += size) {
    chunks.push(text.slice(i, i + size));
  }
  return chunks;
}

// Storage configuration
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, "uploads/");
  },
  filename: function (req, file, cb) {
    cb(null, file.originalname);
  }
});

const upload = multer({ storage: storage });

// Upload route
router.post("/", authMiddleware, upload.single("file"), async (req, res) =>  {
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }

  const filePath = req.file.path;
  const fileExtension = path.extname(req.file.originalname).toLowerCase();
  const filename = req.body.filename || req.file.originalname;

  try {
    const existing = await pool.query(
      "SELECT id FROM documents WHERE filename = $1 AND company_id = $2",
      [filename, req.user.company_id]
    );

    if (existing.rows.length > 0) {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
      return res.status(400).json({ error: "Document is already uploaded. Please rename the file or alias." });
    }

    let content = "";

    if (fileExtension === ".pdf") {
      const dataBuffer = fs.readFileSync(filePath);
      const pdfData = await pdf(dataBuffer);
      content = pdfData.text;
      content = content.replace(/\x00/g, "");
    } else {
      content = fs.readFileSync(filePath, "utf-8");
      content = content.replace(/\x00/g, "");
    }

    // Generate embedding from content
    const chunks = splitIntoChunks(content);
    const embedding = await getEmbedding(chunks.join(" "));
    const summary = await generateSummary(content);
    console.log("AI SUMMARY:", summary);

    // Get excluded roles
    let excludedRoles = [];
    try {
      if (req.body.excludedRoles) {
        excludedRoles = JSON.parse(req.body.excludedRoles);
      }
    } catch (e) {
      console.error("Failed to parse excludedRoles:", e);
    }

    // Store in database
    await pool.query(
      "INSERT INTO documents (filename, content, embedding, summary, uploaded_by, company_id, excluded_roles, file_size) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [
        filename,
        content,
        JSON.stringify(embedding),
        summary,
        req.user.id,
        req.user.company_id,
        excludedRoles,
        req.file.size || 0
      ]
    );

    const userResult = await pool.query(
      "SELECT username FROM users WHERE id = $1",
      [req.user.id]
    );

    const username = userResult.rows[0].username;

    await pool.query(
      "INSERT INTO activity_logs (action, username, document_name) VALUES ($1,$2,$3)",
      ["upload", username, filename]
    );

    res.json({
      message: "File uploaded and stored successfully",
      filename: req.file.filename
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to process file" });
  }
});

router.delete("/:id", authMiddleware, async (req,res)=>{
  const docId = req.params.id;

  try {
    if(req.user.role === "user") {
      return res.status(403).json({error:"Only authorities, admins or managers can delete documents"});
    }

    await pool.query(
      "DELETE FROM documents WHERE id=$1 AND company_id=$2",
      [docId, req.user.company_id]
    );

    res.json({message:"Document deleted successfully"});

  } catch(err){
    console.error(err);
    res.status(500).json({error:"Failed to delete document"});
  }
});

router.put("/:id", authMiddleware, async (req, res) => {
  const docId = req.params.id;
  const { newName } = req.body;

  if (!newName) {
    return res.status(400).json({ error: "New document name is required" });
  }

  try {
    if (req.user.role === "user") {
      return res.status(403).json({ error: "Only managers, admins, or authorities can edit document details" });
    }

    const existing = await pool.query(
      "SELECT id FROM documents WHERE filename = $1 AND company_id = $2 AND id <> $3",
      [newName, req.user.company_id, docId]
    );

    if (existing.rows.length > 0) {
      return res.status(400).json({ error: "A document with this name already exists" });
    }

    await pool.query(
      "UPDATE documents SET filename = $1 WHERE id = $2 AND company_id = $3",
      [newName, docId, req.user.company_id]
    );

    res.json({ message: "Document renamed successfully" });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to rename document" });
  }
});

router.get("/recent", authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, filename, summary
       FROM documents
       WHERE company_id = $1 AND NOT ($2 = ANY(excluded_roles))
       ORDER BY id DESC
       LIMIT 6`,
      [req.user.company_id, req.user.role]
    );

    res.json({documents: result.rows});

  } catch(err){
    console.error(err);
    res.status(500).json({error:"Failed to load recent documents"});
  }
});

router.get("/", authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, filename
       FROM documents
       WHERE company_id = $1 AND NOT ($2 = ANY(excluded_roles))
       ORDER BY filename`,
      [req.user.company_id, req.user.role]
    );

    res.json({ documents: result.rows });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to load documents list" });
  }
});

module.exports = router;