const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const { getEmbedding } = require("../ai/embedding");
const authMiddleware = require("../middleware/auth");

// Cosine similarity function
function cosineSimilarity(vecA, vecB) {
  let dot = 0;
  let magA = 0;
  let magB = 0;

  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    magA += vecA[i] * vecA[i];
    magB += vecB[i] * vecB[i];
  }

  magA = Math.sqrt(magA);
  magB = Math.sqrt(magB);

  return dot / (magA * magB);
}

// Semantic search route secured with authMiddleware and filtered by company_id and excluded_roles
router.get("/", authMiddleware, async (req, res) => {
  try {
    const query = req.query.q;

    if (!query) {
      return res.status(400).json({ error: "Query required" });
    }

    // Generate embedding for query
    const queryEmbedding = await getEmbedding(query);

    // Fetch documents belonging to the user's company and visible to their role
    const result = await pool.query(
      "SELECT id, filename, embedding FROM documents WHERE company_id = $1 AND NOT ($2 = ANY(excluded_roles))",
      [req.user.company_id, req.user.role]
    );

    let scored = [];

    for (let doc of result.rows) {
      if (!doc.embedding) continue;

      const docEmbedding = JSON.parse(doc.embedding);

      const score = cosineSimilarity(queryEmbedding, docEmbedding);

      if (score > 0.45) {
        scored.push({
          id: doc.id,
          filename: doc.filename,
          similarity: score
        });
      }
    }

    // Sort by similarity
    scored.sort((a, b) => b.similarity - a.similarity);

    res.json({
      method: "semantic",
      results: scored.slice(0, 5)
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Semantic search failed" });
  }
});

module.exports = router;