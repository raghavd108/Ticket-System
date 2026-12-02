const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const complainController = require("../controller/complain.controller");
const multer = require("multer");

const { uploadLimiter } = require("../middleware/rateLimit.middleware");

const Router = express.Router();

const MAX_TICKET_FILES = 5;

// =====================================================
// MULTER CONFIGURATION
// =====================================================

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: MAX_TICKET_FILES,
  },
});

// =====================================================
// GET TICKET STATUSES
// GET /statuses
// =====================================================

Router.get(
  "/statuses",
  authMiddleware.verifyToken,
  complainController.getStatuses,
);

// =====================================================
// CREATE TICKET
// POST /postcomplain
// =====================================================

Router.post(
  "/postcomplain",
  uploadLimiter,
  authMiddleware.verifyToken,
  upload.array("image", MAX_TICKET_FILES),
  complainController.complain,
);

// =====================================================
// GET ALL ACCESSIBLE TICKETS
// GET /getcomplain
// =====================================================

Router.get(
  "/getcomplain",
  authMiddleware.verifyToken,
  complainController.getComplain,
);

// =====================================================
// UPDATE TICKET STATUS / ADD REMARK
// PATCH /update-status/:id
// =====================================================

Router.patch(
  "/update-status/:id",
  authMiddleware.verifyToken,
  complainController.updateComplaintStatus,
);

// =====================================================
// DEVELOPER WORK REPORTS
// =====================================================

// GET /reports/developers
// Fetch active Developer employees.

Router.get(
  "/reports/developers",
  authMiddleware.verifyToken,
  complainController.getReportDevelopers,
);

// GET /reports/developer-work?employeeId=&from=&to=
// Generate a developer's work report for a date range.

Router.get(
  "/reports/developer-work",
  authMiddleware.verifyToken,
  complainController.getDeveloperWorkReport,
);

// =====================================================
// GET TICKET ACTIVITY HISTORY
// GET /:id/activity
// =====================================================

Router.get(
  "/:id/activity",
  authMiddleware.verifyToken,
  complainController.getTicketActivity,
);

// =====================================================
// SEARCH TICKETS
// GET /search
// =====================================================

Router.get(
  "/search",
  authMiddleware.verifyToken,
  complainController.searchComplaint,
);

// =====================================================
// GET ASSIGNABLE EMPLOYEES
// GET /:id/assignable-employees
// =====================================================

Router.get(
  "/:id/assignable-employees",
  authMiddleware.verifyToken,
  complainController.listAssignableEmployees,
);

// =====================================================
// ASSIGN TICKET
// PATCH /:id/assign
// =====================================================

Router.patch(
  "/:id/assign",
  authMiddleware.verifyToken,
  complainController.assignComplaint,
);

module.exports = Router;
