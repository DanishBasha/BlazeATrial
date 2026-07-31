const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const Groq = require("groq-sdk");
const authMiddleware = require("../middleware/auth");

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY
});

router.post("/", authMiddleware, async (req, res) => {
  try {

    const { question, docId } = req.body;

    // Filter by company_id and excluded_roles to restrict access
    const result = await pool.query(
      "SELECT content FROM documents WHERE id = $1 AND company_id = $2 AND NOT ($3 = ANY(excluded_roles))",
      [docId, req.user.company_id, req.user.role]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Document not found or access denied" });
    }

    const content = result.rows[0].content.slice(0, 2000);

    const response = await groq.chat.completions.create({
      model: "llama-3.1-8b-instant",
      messages: [
        {
          role: "system",
          content: "Answer the question using the provided document."
        },
        {
          role: "user",
          content: `Document:\n${content}\n\nQuestion: ${question}`
        }
      ]
    });

    res.json({
      answer: response.choices[0].message.content
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "AI question answering failed" });
  }
});

router.post("/compare", authMiddleware, async (req, res) => {
  try {
    const { docId1, docId2 } = req.body;

    if (!docId1 || !docId2) {
      return res.status(400).json({ error: "Two document IDs are required for comparison" });
    }

    const doc1Res = await pool.query(
      "SELECT filename, content FROM documents WHERE id = $1 AND company_id = $2 AND NOT ($3 = ANY(excluded_roles))",
      [docId1, req.user.company_id, req.user.role]
    );

    const doc2Res = await pool.query(
      "SELECT filename, content FROM documents WHERE id = $1 AND company_id = $2 AND NOT ($3 = ANY(excluded_roles))",
      [docId2, req.user.company_id, req.user.role]
    );

    if (doc1Res.rows.length === 0 || doc2Res.rows.length === 0) {
      return res.status(404).json({ error: "One or both documents not found or access denied" });
    }

    const doc1 = doc1Res.rows[0];
    const doc2 = doc2Res.rows[0];

    const content1 = doc1.content.slice(0, 4000);
    const content2 = doc2.content.slice(0, 4000);

    const response = await groq.chat.completions.create({
      model: "llama-3.1-8b-instant",
      messages: [
        {
          role: "system",
          content: "You are an expert document comparison assistant. Compare the original document (Doc 1) and the updated version (Doc 2). Output a detailed, clean markdown report highlighting the differences (what was added, deleted, or changed) and a summary of overall changes. Use code/diff blocks or clean bullet points to make the differences stand out."
        },
        {
          role: "user",
          content: `Document 1 (Original): "${doc1.filename}"\nContent:\n${content1}\n\nDocument 2 (Updated): "${doc2.filename}"\nContent:\n${content2}`
        }
      ]
    });

    res.json({
      filename1: doc1.filename,
      filename2: doc2.filename,
      comparison: response.choices[0].message.content
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Document comparison failed" });
  }
});

module.exports = router;