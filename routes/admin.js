const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const authMiddleware = require("../middleware/auth");
const bcrypt = require("bcrypt");
const nodemailer = require("nodemailer");
const crypto = require("crypto");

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

router.post("/bulk-register", async (req, res) => {
  if (req.user.role !== "authority") {
    return res.status(403).json({ error: "Access denied. Authority only." });
  }

  const { employees } = req.body;
  if (!employees || !Array.isArray(employees) || employees.length === 0) {
    return res.status(400).json({ error: "No employee data provided." });
  }

  const companyId = req.user.company_id;
  const client = await pool.connect();
  const createdUsers = [];
  const errors = [];

  try {
    await client.query("BEGIN");

    // Configure SMTP transport
    const mailConfigured = process.env.SMTP_USER && process.env.SMTP_PASS;
    let transporter = null;
    if (mailConfigured) {
      transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST || "smtp.gmail.com",
        port: parseInt(process.env.SMTP_PORT) || 587,
        secure: process.env.SMTP_SECURE === "true",
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS
        }
      });
    }

    for (let i = 0; i < employees.length; i++) {
      let { role, email } = employees[i];

      if (!role || !email) {
        errors.push(`Row ${i + 1}: Missing fields. Both role and email are required.`);
        continue;
      }

      const emailStr = email.trim().toLowerCase();
      const username = emailStr; // email id is user id

      // Always auto-generate a secure, unique password on the backend
      const password = crypto.randomBytes(8).toString("hex");

      const validRoles = ["manager", "user", "developer", "hr", "sales", "analyst", "support"];
      if (!validRoles.includes(role.toLowerCase())) {
        errors.push(`Row ${i + 1} (${emailStr}): Invalid role "${role}". Allowed roles are: manager, user, developer, hr, sales, analyst, support.`);
        continue;
      }

      // Check if user already exists
      const userCheck = await client.query("SELECT id FROM users WHERE username = $1 OR email = $2", [username, emailStr]);
      if (userCheck.rows.length > 0) {
        errors.push(`Row ${i + 1} (${emailStr}): An account with this email/username already exists.`);
        continue;
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      
      const insertRes = await client.query(
        "INSERT INTO users (username, password, role, email, company_id) VALUES ($1, $2, $3, $4, $5) RETURNING id, username, role, email",
        [username, hashedPassword, role.toLowerCase(), emailStr, companyId]
      );

      const newUser = insertRes.rows[0];

      // Send email
      let emailSent = false;
      let emailError = null;

      const emailBody = `
        <h3>Welcome to KnowledgeOS!</h3>
        <p>Your employee account has been created successfully.</p>
        <p><strong>Login Details:</strong></p>
        <ul>
          <li><strong>Username:</strong> ${newUser.username}</li>
          <li><strong>Password:</strong> ${password}</li>
          <li><strong>Role:</strong> ${newUser.role}</li>
        </ul>
        <p>Please log in at your portal dashboard.</p>
      `;

      if (mailConfigured && transporter) {
        try {
          await transporter.sendMail({
            from: process.env.SMTP_FROM || `"KnowledgeOS Portal" <${process.env.SMTP_USER}>`,
            to: newUser.email,
            subject: "Your KnowledgeOS Credentials",
            html: emailBody
          });
          emailSent = true;
        } catch (mailErr) {
          console.error(`Failed to send email to ${newUser.email}:`, mailErr);
          emailError = mailErr.message;
        }
      } else {
        console.log(`[MOCK EMAIL LOG] To: ${newUser.email} | Subject: Your KnowledgeOS Credentials | Body:\n${emailBody}`);
        emailSent = "mocked";
      }

      createdUsers.push({
        id: newUser.id,
        username: newUser.username,
        role: newUser.role,
        email: newUser.email,
        emailSent,
        emailError
      });
    }

    if (errors.length > 0 && createdUsers.length === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Import failed due to errors.", details: errors });
    }

    await client.query("COMMIT");
    res.json({
      message: `Successfully registered ${createdUsers.length} employee(s).`,
      users: createdUsers,
      errors: errors.length > 0 ? errors : null
    });

  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Database transaction failed during bulk registration" });
  } finally {
    client.release();
  }
});

module.exports = router;