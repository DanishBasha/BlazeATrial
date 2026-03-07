const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const Groq = require("groq-sdk");

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY
});

router.post("/", async (req, res) => {
  try {

    const { question, docId } = req.body;

    const result = await pool.query(
      "SELECT content FROM documents WHERE id = $1",
      [docId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Document not found" });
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