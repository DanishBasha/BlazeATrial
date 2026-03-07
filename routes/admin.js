const express = require("express");
const router = express.Router();
const pool = require("../config/db");

router.get("/company/:id", async (req, res) => {

  const companyId = req.params.id;

  try {

    const company = await pool.query(
      "SELECT id,name FROM companies WHERE id=$1",
      [companyId]
    );

    const users = await pool.query(
      "SELECT id,username,role FROM users WHERE company_id=$1",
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

  const page = parseInt(req.query.page) || 1;
  const limit = 10;
  const offset = (page - 1) * limit;

  try {

    const companies = await pool.query(
`
SELECT 
c.id,
c.name,
COUNT(CASE WHEN u.role='admin' THEN 1 END) AS admins,
COUNT(CASE WHEN u.role='user' THEN 1 END) AS users
FROM companies c
LEFT JOIN users u ON c.id = u.company_id
GROUP BY c.id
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

  try{

    const companies = await pool.query(
      "SELECT COUNT(*) FROM companies"
    );

    const users = await pool.query(
      "SELECT COUNT(*) FROM users WHERE role='user'"
    );

    const admins = await pool.query(
      "SELECT COUNT(*) FROM users WHERE role='admin'"
    );

    const documents = await pool.query(
      "SELECT COUNT(*) FROM documents"
    );

    res.json({
      companies: companies.rows[0].count,
      users: users.rows[0].count,
      admins: admins.rows[0].count,
      documents: documents.rows[0].count
    });

  }catch(err){

    console.error(err);
    res.status(500).json({error:"Dashboard failed"});

  }

});
router.get("/activity", async (req, res) => {

  try {

    const result = await pool.query(
      "SELECT action, username, document_name, created_at FROM activity_logs ORDER BY created_at DESC LIMIT 20"
    );

    res.json({
      logs: result.rows
    });

  } catch (err) {

    console.error(err);
    res.status(500).json({ error: "Failed to load activity logs" });

  }

});

module.exports = router;