const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const authMiddleware = require("../middleware/auth");

// Apply authMiddleware to all routes in admin
router.use(authMiddleware);

router.get("/company/:id", async (req, res) => {
  const companyId = req.params.id;

  // Authorization check: Only owner or the company's authority can access company details
  if (req.user.role !== "owner" && (req.user.role !== "authority" || req.user.company_id !== parseInt(companyId))) {
    return res.status(403).json({ error: "Access denied" });
  }

  try {
    const company = await pool.query(
      "SELECT id,name FROM companies WHERE id=$1",
      [companyId]
    );

    const users = await pool.query(
      "SELECT id,username,role FROM users WHERE company_id=$1 ORDER BY username",
      [companyId]
    );

    res.json({
      company: company.rows[0],
      users: users.rows
    });

  } catch(err){
    console.error(err);
    res.status(500).json({error:"Failed to load company data"});
  }
});

router.get("/companies", async (req, res) => {
  // Only owner can view all companies
  if (req.user.role !== "owner") {
    return res.status(403).json({ error: "Access denied. Owner only." });
  }

  const page = parseInt(req.query.page) || 1;
  const limit = 10;
  const offset = (page - 1) * limit;

  try {
    // Left join users u on c.id = u.company_id and u.role = 'authority' to find the authority of each company
    const companies = await pool.query(
`
SELECT 
  c.id,
  c.name,
  u.id AS authority_user_id,
  u.username AS authority_username,
  COUNT(CASE WHEN u2.role='admin' OR u2.role='manager' THEN 1 END) AS admins,
  COUNT(CASE WHEN u2.role='user' THEN 1 END) AS users,
  COALESCE((SELECT SUM(file_size) FROM documents WHERE company_id = c.id), 0) AS data_used
FROM companies c
LEFT JOIN users u ON c.id = u.company_id AND u.role = 'authority'
LEFT JOIN users u2 ON c.id = u2.company_id AND u2.role != 'authority'
GROUP BY c.id, u.id, u.username
ORDER BY c.id
LIMIT $1 OFFSET $2
`,
[limit, offset]
);

    const count = await pool.query(
      "SELECT COUNT(*) FROM companies"
    );

    res.json({
      companies: companies.rows,
      total: parseInt(count.rows[0].count),
      page: page
    });

  } catch(err){
    console.error(err);
    res.status(500).json({
      error: "Failed to load companies"
    });
  }
});

router.get("/dashboard", async (req, res) => {
  try {
    if (req.user.role === "owner") {
      const companies = await pool.query(
        "SELECT COUNT(*) FROM companies"
      );
      const users = await pool.query(
        "SELECT COUNT(*) FROM users WHERE role='user'"
      );
      const admins = await pool.query(
        "SELECT COUNT(*) FROM users WHERE role='admin' OR role='manager' OR role='authority'"
      );
      const documents = await pool.query(
        "SELECT COUNT(*) FROM documents"
      );
      const dataUsed = await pool.query(
        "SELECT COALESCE(SUM(file_size), 0) AS total FROM documents"
      );

      return res.json({
        companies: companies.rows[0].count,
        users: users.rows[0].count,
        admins: admins.rows[0].count,
        documents: documents.rows[0].count,
        total_data_used: dataUsed.rows[0].total
      });
    } else if (req.user.role === "authority") {
      // Company-specific stats for authority
      const companyId = req.user.company_id;
      const users = await pool.query(
        "SELECT COUNT(*) FROM users WHERE company_id = $1 AND role='user'",
        [companyId]
      );
      const admins = await pool.query(
        "SELECT COUNT(*) FROM users WHERE company_id = $1 AND (role='admin' OR role='manager')",
        [companyId]
      );
      const documents = await pool.query(
        "SELECT COUNT(*) FROM documents WHERE company_id = $1",
        [companyId]
      );

      return res.json({
        companies: 1, // Only their company
        users: users.rows[0].count,
        admins: admins.rows[0].count,
        documents: documents.rows[0].count
      });
    } else {
      return res.status(403).json({ error: "Access denied" });
    }

  } catch(err){
    console.error(err);
    res.status(500).json({error:"Dashboard failed"});
  }
});

router.get("/activity", async (req, res) => {
  try {
    let result;
    if (req.user.role === "owner") {
      result = await pool.query(
        "SELECT action, username, document_name, created_at FROM activity_logs ORDER BY created_at DESC LIMIT 20"
      );
    } else if (req.user.role === "authority") {
      // Scoped activity logs for company
      result = await pool.query(
        `SELECT a.action, a.username, a.document_name, a.created_at 
         FROM activity_logs a 
         JOIN users u ON a.username = u.username 
         WHERE u.company_id = $1 
         ORDER BY a.created_at DESC 
         LIMIT 20`,
        [req.user.company_id]
      );
    } else {
      return res.status(403).json({ error: "Access denied" });
    }

    res.json({
      logs: result.rows
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to load activity logs" });
  }
});

module.exports = router;