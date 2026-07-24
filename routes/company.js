const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const authMiddleware = require("../middleware/auth");

router.use(authMiddleware);

// Only owner can create, update, or delete companies
router.post("/", async (req,res)=>{
  if (req.user.role !== "owner") {
    return res.status(403).json({error: "Access denied. Owner only."});
  }

  try{
    const {name} = req.body;
    if(!name){
      return res.status(400).json({error:"Company name required"});
    }

    const result = await pool.query(
      "INSERT INTO companies (name) VALUES ($1) RETURNING *",
      [name]
    );

    res.json({
      message:"Company created",
      company:result.rows[0]
    });
  }catch(err){
    if (err.code === "23505") {
      return res.status(400).json({error: "Company name already exists"});
    }
    console.error(err);
    res.status(500).json({error:"Failed to create company"});
  }
});

router.get("/", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM companies ORDER BY name"
    );

    res.json({
      companies: result.rows
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      error: "Failed to fetch companies"
    });
  }
});

// Update company
router.put("/:id", async (req, res) => {
  if (req.user.role !== "owner") {
    return res.status(403).json({error: "Access denied. Owner only."});
  }

  const { id } = req.params;
  const { name } = req.body;

  if (!name) {
    return res.status(400).json({ error: "Company name required" });
  }

  try {
    const result = await pool.query(
      "UPDATE companies SET name = $1 WHERE id = $2 RETURNING *",
      [name, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Company not found" });
    }

    res.json({
      message: "Company updated successfully",
      company: result.rows[0]
    });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(400).json({error: "Company name already exists"});
    }
    console.error(err);
    res.status(500).json({ error: "Failed to update company" });
  }
});

// Delete company
router.delete("/:id", async (req, res) => {
  if (req.user.role !== "owner") {
    return res.status(403).json({error: "Access denied. Owner only."});
  }

  const companyId = req.params.id;

  try {
    // delete documents
    await pool.query(
      "DELETE FROM documents WHERE company_id=$1",
      [companyId]
    );

    // Nullify references in documents for users of this company to avoid foreign key violation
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
    const result = await pool.query(
      "DELETE FROM companies WHERE id=$1 RETURNING *",
      [companyId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Company not found" });
    }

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

module.exports = router;