const express = require("express");
const router = express.Router();
const pool = require("../config/db");

router.post("/", async (req,res)=>{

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
module.exports = router;