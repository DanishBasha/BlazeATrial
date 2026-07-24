const authMiddleware = require("../middleware/auth");
const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const { getEmbedding } = require("../ai/embedding");

// cosine similarity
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

  if (magA === 0 || magB === 0) return 0;

  return dot / (magA * magB);
}

router.get("/", authMiddleware, async (req, res) => {
  try {
    let query = req.query.query;

    if (!query) {
      return res.status(400).json({ error: "Query required" });
    }

    query = query.toLowerCase().trim();

    // create embedding for semantic search
    const queryEmbedding = await getEmbedding(query);

    // load all documents visible to the user's role (not in excluded_roles)
    const allDocs = await pool.query(
      "SELECT id, filename, content, summary, embedding FROM documents WHERE company_id = $1 AND NOT ($2 = ANY(excluded_roles))",
      [req.user.company_id, req.user.role]
    );

    let results = [];

    for (let doc of allDocs.rows) {
      if (!doc.embedding) continue;

      const docEmbedding = JSON.parse(doc.embedding);

      const semanticScore = cosineSimilarity(queryEmbedding, docEmbedding);

      const filename = doc.filename ? doc.filename.toLowerCase() : "";
      const content = doc.content ? doc.content.toLowerCase() : "";
      const summary = doc.summary ? doc.summary.toLowerCase() : "";

      // keyword checks
      const filenameMatch = filename.includes(query) ? 1 : 0;
      const contentMatch = content.includes(query) ? 1 : 0;
      const summaryMatch = summary.includes(query) ? 1 : 0;

      // keyword score
      const keywordScore = filenameMatch || contentMatch || summaryMatch ? 1 : 0;

      // hybrid ranking (filename matches weighted higher)
      const hybridScore =
        (0.5 * semanticScore) +
        (0.3 * keywordScore) +
        (0.2 * filenameMatch);

      results.push({
        id: doc.id,
        filename: doc.filename,
        summary: doc.summary,
        semanticScore,
        keywordScore,
        hybridScore
      });
    }

    // Sort by hybrid rank
    results.sort((a, b) => b.hybridScore - a.hybridScore);

    res.json({
      results: results.slice(0, 10)
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Hybrid search failed" });
  }
});

module.exports = router;