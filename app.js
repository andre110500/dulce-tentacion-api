var createError = require("http-errors");
var express = require("express");
var path = require("path");
var cookieParser = require("cookie-parser");
var logger = require("morgan");
require("dotenv").config();

process.on("uncaughtException", (err, origin) => {
  console.error("\n====== UNCAUGHT EXCEPTION ======");
  console.error("Origin:", origin);
  console.error("Message:", err.message);
  console.error("Stack:", err.stack);
  console.error("================================\n");
  process.exit(1);
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("\n====== UNHANDLED PROMISE REJECTION ======");
  console.error("Reason:", reason?.message || reason);
  console.error("Stack:", reason?.stack || "No stack trace available");
  console.error("=========================================\n");
});

var usersRouter = require("./routes/users");
var productsRouter = require(`./routes/products`);

var genericRouter = require(`./routes/generic`);
var discountsRouter = require("./routes/discounts");
var carouselRouter = require("./routes/carousel");
var statusRouter = require("./routes/status");
const cors = require("cors");
var app = express();
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

// Set up mongoose connection
const mongoose = require("mongoose");
mongoose.set("strictQuery", false);
const mongoDB = process.env.MONGODB_URI || process.env.DEV_DB_URL;

main().catch((err) => {
  console.error("\n====== MONGODB CONNECTION ERROR ======");
  console.error("Message:", err.message);
  console.error("Stack:", err.stack);
  console.error("=====================================\n");
  process.exit(1);
});
async function main() {
  await mongoose.connect(mongoDB);
  console.log("connected to mongoDB");
}

// view engine setup
/* app.set("views", path.join(__dirname, "views"));
app.set("view engine", "jade"); */

app.use(logger("dev"));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use(helmet());
/* app.use(express.static(path.join(__dirname, "public"))); */

const allowedOrigins = (
  process.env.CLIENTSCORS_ALLOWED_ORIGINS ||
  process.env.DEV_CORS_ALLOWED_ORIGINS ||
  ""
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
console.log(allowedOrigins);
app.use(
  cors({
    origin: allowedOrigins,
  })
);

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10000, // maximum of 100 requests per windowMs
  message: "Too many requests from this IP, please try again later.",
});
app.use(limiter);

app.use("/generic", genericRouter);
app.use("/users", usersRouter);
app.use("/products", productsRouter);
app.use("/discounts", discountsRouter);
app.use("/carousel", carouselRouter);
app.use("/status", statusRouter);

// catch 404 and forward to error handler
app.use(function (req, res, next) {
  next(createError(404));
});

// error handler
app.use(function (err, req, res, next) {
  // set locals, only providing error in development
  res.locals.message = err.message;
  res.locals.error = req.app.get("env") === "development" ? err : {};

  // render the error page
  res.status(err.status || 500);
  res.send(req.app.get("env") === "development" ? err.message : "error");
});

module.exports = app;
