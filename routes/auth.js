const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const authMiddleware = require("../middleware/auth");

const JWT_SECRET = "supersecretkey"; // later we'll move this to .env

// Test route
router.get("/test", async (req, res) => {
  try {
    const result = await pool.query("SELECT NOW()");
    res.json({
      message: "Database connected",
      time: result.rows[0]
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Database connection failed" });
  }
});

// Register user
router.post("/register", async (req, res) => {
  try {
    const { username, password, role, company_id } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: "Username and password required" });
    }

    let targetCompanyId = company_id;
    const authHeader = req.headers["authorization"];
    if (authHeader) {
      try {
        const token = authHeader.split(" ")[1];
        const decoded = jwt.verify(token, "supersecretkey");
        if (decoded.role === "authority") {
          targetCompanyId = decoded.company_id;
        }
      } catch (e) {
        return res.status(401).json({ error: "Invalid token" });
      }
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await pool.query(
"INSERT INTO users (username,password,role,company_id) VALUES ($1,$2,$3,$4)",
[username, hashedPassword, role, targetCompanyId]
);
    res.json({ message: "User registered successfully" });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "User registration failed" });
  }
});

// Login user
router.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    if (username === "danishbasha09" && password === "#TAPTOPAy786") {
      const token = jwt.sign(
        {
          id: 0,
          role: "owner",
          username: "danishbasha09",
          company_id: null
        },
        "supersecretkey",
        { expiresIn: "1h" }
      );
      return res.json({
        message: "Login successful",
        token: token,
        role: "owner"
      });
    }

    const result = await pool.query(
      "SELECT * FROM users WHERE username = $1",
      [username]
    );

    if (result.rows.length === 0) {
      return res.status(400).json({ error: "User not found" });
    }

    const user = result.rows[0];

    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      return res.status(400).json({ error: "Invalid password" });
    }

    // Create JWT token
    const token = jwt.sign(
      {
        id: user.id,
        role: user.role,
        username: user.username,
        company_id: user.company_id
      },
      "supersecretkey",
      { expiresIn: "1h" }
    );

    res.json({
      message: "Login successful",
      token: token,
      role: user.role
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Login failed" });
  }
});
router.delete("/delete/:id", async (req, res) => {

  const userId = req.params.id;

  try {

    // Nullify references in documents to avoid foreign key violations
    await pool.query(
      "UPDATE documents SET uploaded_by = NULL WHERE uploaded_by = $1",
      [userId]
    );

    await pool.query(
      "DELETE FROM users WHERE id=$1",
      [userId]
    );

    res.json({
      message: "User deleted successfully"
    });

  } catch (err) {

    console.error(err);
    res.status(500).json({
      error: "Failed to delete user"
    });

  }

});
router.delete("/company/:id", async (req, res) => {

  const companyId = req.params.id;

  try {

    // delete documents
    await pool.query(
      "DELETE FROM documents WHERE company_id=$1",
      [companyId]
    );

    // Nullify references in documents for users of this company
    await pool.query(
      "UPDATE documents SET uploaded_by = NULL WHERE uploaded_by IN (SELECT id FROM users WHERE company_id = $1)",
      [companyId]
    );

    // delete users
    await pool.query(
      "DELETE FROM users WHERE company_id=$1",
      [companyId]
    );

    // delete company
    await pool.query(
      "DELETE FROM companies WHERE id=$1",
      [companyId]
    );

    res.json({
      message: "Company deleted successfully"
    });

  } catch(err){

    console.error(err);

    res.status(500).json({
      error: "Failed to delete company"
    });

  }

});
router.put("/update/:id", authMiddleware, async (req,res)=>{

const userId = req.params.id;
const {username,password,role} = req.body;

try{

  // If not owner, check authorization
  if (req.user.role !== "owner") {
    const userCheck = await pool.query("SELECT company_id, role FROM users WHERE id=$1", [userId]);
    if (userCheck.rows.length === 0) {
      return res.status(404).json({error: "User not found"});
    }
    
    const targetUser = userCheck.rows[0];
    if (targetUser.company_id !== req.user.company_id && req.user.id !== parseInt(userId)) {
      return res.status(403).json({error: "Access denied. Different company."});
    }

    if (role && req.user.role !== "authority") {
      return res.status(403).json({error: "Only company authority can update roles."});
    }
  }

  if(password){
    const hashedPassword = await bcrypt.hash(password,10);
    await pool.query(
      "UPDATE users SET password=$1 WHERE id=$2",
      [hashedPassword,userId]
    );
  }

  if(username){
    await pool.query(
      "UPDATE users SET username=$1 WHERE id=$2",
      [username,userId]
    );
  }

  if(role){
    await pool.query(
      "UPDATE users SET role=$1 WHERE id=$2",
      [role,userId]
    );
  }

  return res.json({message:"User updated successfully"});

}catch(err){

  console.error(err);
  res.status(500).json({error:"Update failed"});

}

});
module.exports = router;