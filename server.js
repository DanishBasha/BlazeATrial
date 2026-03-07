require("dotenv").config();
const express = require("express");
const cors = require("cors");

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static("public"));
app.use("/uploads", express.static("uploads"));
app.use("/api/auth", require("./routes/auth"));
app.use("/api/upload", require("./routes/upload"));
app.use("/api/search", require("./routes/search"));
app.use("/api/admin", require("./routes/admin"));
app.use("/api/semantic-search", require("./routes/semanticSearch"));
app.use("/api/hybrid-search", require("./routes/hybridSearch"));
app.use("/api/ask", require("./routes/ask"));
app.use("/api/company", require("./routes/company"));
app.use("/api/admin", require("./routes/admin"));

app.get("/", (req, res) => {
  res.send("Server is working");
});

app.listen(5000, () => {
  console.log("Server running on port 5000");
});