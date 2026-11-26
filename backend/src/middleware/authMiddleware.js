const jwt = require("jsonwebtoken");
const prisma = require("../config/prisma");

// =====================================================
// GET TOKEN
// =====================================================

function getToken(req) {
  // Check cookie
  if (req.cookies?.token) {
    return req.cookies.token;
  }

  // Check Authorization header
  if (req.headers.authorization) {
    const authHeader = req.headers.authorization;

    if (authHeader.startsWith("Bearer ")) {
      return authHeader.split(" ")[1];
    }
  }

  return null;
}

// =====================================================
// USER PERMISSIONS
// All permissions come from the database.
// Never trust frontend or JWT permission values.
// =====================================================

function getPermissions(user) {
  const isSuperAdmin = user?.isSuperAdmin === true;

  const role = String(user?.role || "")
    .trim()
    .toLowerCase();

  const designation = user?.designationRef || {};

  return {
    isSuperAdmin,

    // ================================================
    // TICKET PERMISSIONS
    // ================================================

    canViewAllTickets:
      isSuperAdmin ||
      role === "admin" ||
      designation.canViewAllTickets === true,

    canAssignTickets:
      isSuperAdmin || role === "admin" || designation.canAssignTickets === true,

    // ================================================
    // USER MANAGEMENT PERMISSION
    // ================================================

    canManageUsers: isSuperAdmin || designation.canManageUsers === true,

    // ================================================
    // ORGANISATION PERMISSION
    // Admin, SuperAdmin and management employees
    // ================================================

    canCreateOrganisation:
      isSuperAdmin || role === "admin" || designation.canManageUsers === true,

    // ================================================
    // OFFERS PERMISSION
    // ================================================

    canPublishOffers: isSuperAdmin || designation.canPublishOffers === true,

    // ================================================
    // EMPLOYEE NOTIFICATION PERMISSION
    // ================================================

    canNotifyEmployees:
      isSuperAdmin ||
      (role === "employee" && designation.canNotifyEmployees === true),

    // ================================================
    // MANAGEMENT LEVEL
    // ================================================

    managementLevel: isSuperAdmin
      ? 999999
      : Number(designation.managementLevel || 0),
  };
}

// =====================================================
// AUTHENTICATE USER
// =====================================================

async function authenticate(req, res) {
  const token = getToken(req);

  if (!token) {
    res.status(401).json({
      message: "Access denied. Token not found",
    });

    return null;
  }

  let decoded;

  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
  } catch (error) {
    console.error("AUTH ERROR:", error.message);

    res.status(401).json({
      message: "Invalid or expired token",
    });

    return null;
  }

  // ================================================
  // FETCH CURRENT USER AND PERMISSIONS
  // ================================================

  const user = await prisma.user.findUnique({
    where: {
      id: String(decoded.id || ""),
    },

    select: {
      id: true,
      role: true,
      organisationId: true,
      userName: true,
      email: true,
      designation: true,
      tokenVersion: true,
      isRevoked: true,
      isSuperAdmin: true,

      // Mandatory password-change status
      mustChangePassword: true,

      designationRef: {
        select: {
          canViewAllTickets: true,
          canAssignTickets: true,
          canManageUsers: true,

          // OFFER PERMISSION
          canPublishOffers: true,

          // EMPLOYEE NOTIFICATION PERMISSION
          canNotifyEmployees: true,

          // MANAGEMENT LEVEL
          managementLevel: true,
        },
      },
    },
  });

  // ================================================
  // CHECK SESSION
  // ================================================

  if (!user || user.tokenVersion !== Number(decoded.tokenVersion ?? 0)) {
    res.status(401).json({
      code: "SESSION_EXPIRED",
      message: "Your session has expired. Please log in again.",
    });

    return null;
  }

  // ================================================
  // CHECK ACCOUNT REVOCATION
  // ================================================

  if (user.isRevoked) {
    res.status(401).json({
      code: "ACCOUNT_REVOKED",
      message:
        "Access to this account has been revoked. Please contact your administrator.",
    });

    return null;
  }

  // ================================================
  // GET CURRENT DATABASE PERMISSIONS
  // ================================================

  const permissions = getPermissions(user);

  return {
    id: user.id,

    role: user.role,

    organisation: user.organisationId,

    organisationId: user.organisationId,

    userName: user.userName,

    email: user.email,

    designation: user.designation,

    designationRef: user.designationRef,

    isSuperAdmin: user.isSuperAdmin === true,

    isRevoked: user.isRevoked,

    tokenVersion: user.tokenVersion,

    // Mandatory password-change status
    mustChangePassword: user.mustChangePassword === true,

    // Current database permissions
    permissions,
  };
}

// =====================================================
// VERIFY TOKEN
// All authenticated users
// =====================================================

async function verifyToken(req, res, next) {
  try {
    const user = await authenticate(req, res);

    if (!user) return;

    req.user = user;

    next();
  } catch (error) {
    console.error("AUTH ERROR:", error);

    return res.status(500).json({
      message: "Unable to verify session",
    });
  }
}

// =====================================================
// VERIFY MANDATORY PASSWORD CHANGE
//
// Users with mustChangePassword = true can only:
// 1. Complete their mandatory password change.
// 2. Logout.
//
// Add this middleware after verifyToken on all
// normal protected routes.
//
// Do NOT add it to:
// - /complete-initial-password
// - /logout
// =====================================================

async function verifyPasswordChangeComplete(req, res, next) {
  try {
    if (req.user?.mustChangePassword === true) {
      return res.status(403).json({
        success: false,
        code: "PASSWORD_CHANGE_REQUIRED",
        mustChangePassword: true,
        message: "Please change your password before continuing.",
      });
    }

    return next();
  } catch (error) {
    console.error("PASSWORD STATUS ERROR:", error);

    return res.status(500).json({
      message: "Unable to verify password status",
    });
  }
}

// =====================================================
// VERIFY ADMIN
// Admin OR SuperAdmin
// =====================================================

async function verifyAdmin(req, res, next) {
  try {
    const user = await authenticate(req, res);

    if (!user) return;

    if (user.role !== "admin" && user.isSuperAdmin !== true) {
      return res.status(403).json({
        code: "ADMIN_ACCESS_DENIED",
        message: "Access denied. Admin only",
      });
    }

    req.user = user;

    next();
  } catch (error) {
    console.error("ADMIN AUTH ERROR:", error);

    return res.status(500).json({
      message: "Unable to verify session",
    });
  }
}

// =====================================================
// VERIFY MANAGEMENT ACCESS
// SuperAdmin OR canManageUsers
// =====================================================

async function verifyManagementAccess(req, res, next) {
  try {
    const user = await authenticate(req, res);

    if (!user) return;

    if (user.permissions.canManageUsers !== true) {
      return res.status(403).json({
        code: "MANAGEMENT_ACCESS_DENIED",
        message: "Access denied. You do not have permission to manage users.",
      });
    }

    req.user = user;

    next();
  } catch (error) {
    console.error("MANAGEMENT AUTH ERROR:", error);

    return res.status(500).json({
      message: "Unable to verify session",
    });
  }
}

// =====================================================
// VERIFY ORGANISATION ACCESS
//
// Admin OR SuperAdmin OR canManageUsers
//
// CEO / CTO get access through their
// designation's canManageUsers permission.
// =====================================================

async function verifyOrganisationAccess(req, res, next) {
  try {
    const user = await authenticate(req, res);

    if (!user) return;

    if (user.permissions.canCreateOrganisation !== true) {
      return res.status(403).json({
        code: "ORGANISATION_ACCESS_DENIED",
        message:
          "Access denied. You do not have permission to create organisations.",
      });
    }

    req.user = user;

    next();
  } catch (error) {
    console.error("ORGANISATION AUTH ERROR:", error);

    return res.status(500).json({
      message: "Unable to verify organisation permissions",
    });
  }
}

// =====================================================
// VERIFY SUPERADMIN
// Only SuperAdmin
// =====================================================

async function verifySuperAdmin(req, res, next) {
  try {
    const user = await authenticate(req, res);

    if (!user) return;

    if (user.isSuperAdmin !== true) {
      return res.status(403).json({
        code: "SUPERADMIN_ACCESS_DENIED",
        message: "Access denied. Only SuperAdmin can perform this action.",
      });
    }

    req.user = user;

    next();
  } catch (error) {
    console.error("SUPERADMIN AUTH ERROR:", error);

    return res.status(500).json({
      message: "Unable to verify session",
    });
  }
}

// =====================================================
// VERIFY OFFER ACCESS
// SuperAdmin OR canPublishOffers
// =====================================================

async function verifyOfferAccess(req, res, next) {
  try {
    const user = await authenticate(req, res);

    if (!user) return;

    if (user.permissions.canPublishOffers !== true) {
      return res.status(403).json({
        code: "OFFER_ACCESS_DENIED",
        message:
          "Access denied. You do not have permission to create, edit or publish offers.",
      });
    }

    req.user = user;

    next();
  } catch (error) {
    console.error("OFFER AUTH ERROR:", error);

    return res.status(500).json({
      message: "Unable to verify offer permissions",
    });
  }
}

// =====================================================
// VERIFY EMPLOYEE NOTIFICATION ACCESS
//
// SuperAdmin OR employee whose designation has
// canNotifyEmployees = true
// =====================================================

async function verifyEmployeeNotificationAccess(req, res, next) {
  try {
    const user = await authenticate(req, res);

    if (!user) return;

    if (user.permissions.canNotifyEmployees !== true) {
      return res.status(403).json({
        code: "EMPLOYEE_NOTIFICATION_ACCESS_DENIED",
        message:
          "Access denied. You do not have permission to send employee notifications.",
      });
    }

    req.user = user;

    next();
  } catch (error) {
    console.error("EMPLOYEE NOTIFICATION AUTH ERROR:", error);

    return res.status(500).json({
      message: "Unable to verify employee notification permissions",
    });
  }
}

// =====================================================
// EXPORTS
// =====================================================

module.exports = {
  verifyToken,
  verifyPasswordChangeComplete,
  verifyAdmin,
  verifyManagementAccess,
  verifyOrganisationAccess,
  verifySuperAdmin,
  verifyOfferAccess,
  verifyEmployeeNotificationAccess,
  getPermissions,
};
