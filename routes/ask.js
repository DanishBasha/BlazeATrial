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

module.exports = router;