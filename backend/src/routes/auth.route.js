const express = require("express");

const authController = require("../controller/auth.controller");
const authMiddleware = require("../middleware/authMiddleware");

const {
  authLimiter,
  registerLimiter,
  passwordLimiter,
} = require("../middleware/rateLimit.middleware");

const Router = express.Router();

// The general API limiter is already applied to every /api route in
// app.js; applying it again here counted each auth request twice.

// =====================================================
// PUBLIC ROUTES
// =====================================================

// Login
Router.post("/login", authLimiter, authController.login);

// =====================================================
// USER REGISTRATION
//
// Access:
// SuperAdmin or users with canManageUsers permission.
//
// Elevated designations can only be assigned by SuperAdmin.
//
// Rate limit:
// 10 registrations per 15 minutes per authenticated user.
//
// Authentication and password-change checks must execute
// BEFORE registerLimiter so req.user.id is available.
// =====================================================

Router.post(
  "/register",
  authMiddleware.verifyToken,
  authMiddleware.verifyPasswordChangeComplete,
  authMiddleware.verifyManagementAccess,
  registerLimiter,
  authController.register,
);

// =====================================================
// AUTHENTICATED USER ROUTES
// =====================================================

// Get current logged-in user
// Kept accessible so the frontend can retrieve the user's
// current account status, including mustChangePassword.
Router.get("/me", authMiddleware.verifyToken, authController.getMe);

// =====================================================
// MANDATORY INITIAL PASSWORD CHANGE
//
// Used when:
// 1. An administrator creates a new user.
// 2. An administrator resets an existing user's password.
//
// Requires:
// - New password
// - Confirm password
//
// This route MUST NOT use verifyPasswordChangeComplete,
// otherwise the user cannot complete the password change.
// =====================================================

Router.patch(
  "/complete-initial-password",
  authMiddleware.verifyToken,
  passwordLimiter,
  authController.completeInitialPasswordChange,
);

// =====================================================
// UPDATE OWN PROFILE
// =====================================================

Router.patch(
  "/update-profile",
  authMiddleware.verifyToken,
  authMiddleware.verifyPasswordChangeComplete,
  authController.updateProfile,
);

// =====================================================
// UPDATE OWN PASSWORD
//
// Requires current password verification.
//
// Rate limit:
// 5 requests per 15 minutes per authenticated user.
// =====================================================

Router.patch(
  "/update-password",
  authMiddleware.verifyToken,
  authMiddleware.verifyPasswordChangeComplete,
  passwordLimiter,
  authController.updatePassword,
);

// =====================================================
// SAVE FCM TOKEN
// =====================================================

Router.post(
  "/fcm-token",
  authMiddleware.verifyToken,
  authMiddleware.verifyPasswordChangeComplete,
  authController.saveFcmToken,
);

// =====================================================
// LOGOUT
//
// Kept accessible even when password change is pending.
// =====================================================

Router.post("/logout", authMiddleware.verifyToken, authController.logout);

// =====================================================
// USER MANAGEMENT ROUTES
//
// SuperAdmin or users with canManageUsers permission.
// =====================================================

// Get employees
Router.get(
  "/employees",
  authMiddleware.verifyToken,
  authMiddleware.verifyPasswordChangeComplete,
  authMiddleware.verifyManagementAccess,
  authController.getEmployees,
);

// Get clients and employees
Router.get(
  "/getUser",
  authMiddleware.verifyToken,
  authMiddleware.verifyPasswordChangeComplete,
  authMiddleware.verifyManagementAccess,
  authController.getUser,
);

// Update employee or client
// Management-level restrictions are checked in controller.
Router.patch(
  "/update-user/:userId",
  authMiddleware.verifyToken,
  authMiddleware.verifyPasswordChangeComplete,
  authMiddleware.verifyManagementAccess,
  authController.updateUser,
);

// Revoke account access
// Management-level restrictions are checked in controller.
Router.patch(
  "/revoke-user/:userId",
  authMiddleware.verifyToken,
  authMiddleware.verifyPasswordChangeComplete,
  authMiddleware.verifyManagementAccess,
  authController.revokeUser,
);

// Restore account access
Router.patch(
  "/restore-user/:userId",
  authMiddleware.verifyToken,
  authMiddleware.verifyPasswordChangeComplete,
  authMiddleware.verifyManagementAccess,
  authController.restoreUser,
);

// =====================================================
// EXPORT ROUTER
// =====================================================

module.exports = Router;
