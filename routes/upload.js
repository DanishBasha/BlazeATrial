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

// Store in database
await pool.query(
  "INSERT INTO documents (filename, content, embedding, summary, uploaded_by, company_id) VALUES ($1,$2,$3,$4,$5,$6)",
  [
    filename,
    content,
    JSON.stringify(embedding),
    summary,
    req.user.id,
    req.user.company_id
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

try{

if(req.user.role !== "admin"){
return res.status(403).json({error:"Only admins can delete documents"});
}

await pool.query(
"DELETE FROM documents WHERE id=$1 AND company_id=$2",
[docId, req.user.company_id]
);

res.json({message:"Document deleted successfully"});

}catch(err){

console.error(err);
res.status(500).json({error:"Failed to delete document"});

}

});
router.get("/recent", authMiddleware, async (req, res) => {

try{

const result = await pool.query(
`SELECT id, filename, summary
 FROM documents
 WHERE company_id = $1
 ORDER BY id DESC
 LIMIT 6`,
[req.user.company_id]
);

res.json({documents: result.rows});

}catch(err){

console.error(err);
res.status(500).json({error:"Failed to load recent documents"});

}

});
module.exports = router;