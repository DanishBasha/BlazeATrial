const express = require("express");
const router = express.Router();
const pool = require("../config/db");

// Keyword search
router.get("/", async (req, res) => {
  try {
    const query = req.query.q;

    if (!query) {
      return res.status(400).json({ error: "Search query required" });
    }

    const result = await pool.query(
      "SELECT id, filename, LEFT(content, 200) AS preview FROM documents WHERE content ILIKE $1",
      [`%${query}%`]
    );

    res.json({
      method: "keyword",
      results: result.rows
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Search failed" });
  }
});

module.exports = router;