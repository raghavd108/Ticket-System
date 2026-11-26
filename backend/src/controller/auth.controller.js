const prisma = require("../config/prisma");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const { getPermissions } = require("../middleware/authMiddleware");

const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
  maxAge: 24 * 60 * 60 * 1000,
};

// =====================================================
// DESIGNATION HELPER
// =====================================================

async function findDesignation(name) {
  const value = String(name || "").trim();
  if (!value) return null;

  return prisma.designation.findUnique({
    where: { name: value },
  });
}

function isSuperAdmin(user) {
  return user?.isSuperAdmin === true;
}

function buildUserPermissions(user) {
  const basePermissions = getPermissions(user || {});
  const designation = user?.designationRef;

  if (!designation) {
    return {
      ...basePermissions,
      canPublishOffers: basePermissions?.canPublishOffers === true,
      canNotifyEmployees: basePermissions?.canNotifyEmployees === true,
    };
  }

  return {
    ...basePermissions,
    canViewAllTickets: designation.canViewAllTickets === true,
    canAssignTickets: designation.canAssignTickets === true,
    canManageUsers: designation.canManageUsers === true,
    canPublishOffers: designation.canPublishOffers === true,
    canNotifyEmployees: designation.canNotifyEmployees === true,
    managementLevel: Number(designation.managementLevel || 0),
  };
}

function actorPermissions(user) {
  return user?.permissions || buildUserPermissions(user || {});
}

function isManagementUser(user) {
  return actorPermissions(user).canManageUsers === true;
}

function getManagementLevel(user) {
  if (isSuperAdmin(user)) return 999999;

  return Number(
    user?.permissions?.managementLevel ??
      user?.designationRef?.managementLevel ??
      0,
  );
}

// Designations that grant user-management rights (e.g. Administrator,
// CEO, CTO) can only be assigned by the SuperAdmin. Managers may still
// onboard staff such as Customer Care, BDM or Sales below their own level.
function grantsUserManagement(designation) {
  return designation?.canManageUsers === true;
}

function getActorOrganisationId(user) {
  return String(
    user?.organisation?.id || user?.organisationId || user?.organisation || "",
  );
}

// =====================================================
// MANAGEABLE USER QUERY
// =====================================================

function manageableUserWhere(organisationId, superAdmin = false) {
  if (superAdmin) {
    return {
      isSuperAdmin: false,
      OR: [{ role: "employee" }, { role: "client" }, { role: "admin" }],
    };
  }

  return {
    OR: [
      {
        role: "employee",
        organisationId,
      },
      {
        role: "client",
        assignedEmployees: {
          some: {
            employee: {
              organisationId,
              role: "employee",
            },
          },
        },
      },
    ],
  };
}

// =====================================================
// HIERARCHY PERMISSION
// =====================================================

function canManageTarget(actor, target) {
  if (isSuperAdmin(actor)) return true;

  if (!isManagementUser(actor)) return false;

  if (!target || target.isSuperAdmin === true) {
    return false;
  }

  return getManagementLevel(actor) > getManagementLevel(target);
}

function managementDenied(
  res,
  message = "You cannot manage a user with an equal or higher management level",
) {
  return res.status(403).json({
    code: "INSUFFICIENT_MANAGEMENT_LEVEL",
    message,
  });
}

// =====================================================
// SERIALIZE USER
// =====================================================

function serializeUser(user) {
  if (!user) return null;

  const {
    password,
    organisationId,
    assignedEmployees,
    assignedToClients,
    organisationsCreated,
    designationRef,
    tokenVersion,
    fcmToken,
    ...rest
  } = user;

  const result = {
    ...rest,
    _id: user.id,
  };

  result.permissions = buildUserPermissions(user);

  if (designationRef) {
    result.designationRef = {
      name: designationRef.name || user.designation || null,
      canViewAllTickets: designationRef.canViewAllTickets === true,
      canAssignTickets: designationRef.canAssignTickets === true,
      canManageUsers: designationRef.canManageUsers === true,
      canPublishOffers: designationRef.canPublishOffers === true,
      canNotifyEmployees: designationRef.canNotifyEmployees === true,
      managementLevel: Number(designationRef.managementLevel || 0),
    };
  }

  if (user.organisation) {
    result.organisation = {
      _id: user.organisation.id,
      id: user.organisation.id,
      name: user.organisation.name,
    };
  } else if (organisationId) {
    result.organisation = organisationId;
  }

  if (Array.isArray(assignedEmployees)) {
    result.assignedEmployee = assignedEmployees.map((assignment) => {
      if (!assignment.employee) return assignment.employeeId;

      return {
        _id: assignment.employee.id,
        name: assignment.employee.name,
        userName: assignment.employee.userName,
        email: assignment.employee.email,
        mobileNumber: assignment.employee.mobileNumber ?? null,
        ...(assignment.employee.designation !== undefined
          ? { designation: assignment.employee.designation }
          : {}),
      };
    });
  }

  return result;
}

// =====================================================
// REGISTER USER
// =====================================================

async function register(req, res) {
  try {
    const actor = req.user;

    if (!actor || !isManagementUser(actor)) {
      return res.status(403).json({
        message: "You do not have permission to create users",
      });
    }

    const {
      organisation,
      name,
      userName,
      email,
      password,
      role,
      designation,
      mobileNumber,
      assignedEmployee,
    } = req.body || {};

    if (!userName || !email || !password || !role) {
      return res.status(400).json({
        message: "Username, email, password and role are required",
      });
    }

    if (!["admin", "client", "employee"].includes(role)) {
      return res.status(400).json({
        message: "Invalid role",
      });
    }

    if (role === "admin" && !isSuperAdmin(actor)) {
      return res.status(403).json({
        message: "Only SuperAdmin can create admin accounts",
      });
    }

    const normalizedName = String(name || "").trim();
    const normalizedUserName = String(userName).trim();
    const normalizedEmail = String(email).trim().toLowerCase();

    if (!normalizedName) {
      return res.status(400).json({
        message: "Name is required",
      });
    }

    if (normalizedName.length > 191) {
      return res.status(400).json({
        message: "Name cannot exceed 191 characters",
      });
    }

    const normalizedMobileNumber = String(mobileNumber || "").trim();
    const normalizedDesignation = String(designation || "").trim();

    if (!normalizedUserName || !normalizedEmail || !password) {
      return res.status(400).json({
        message: "Username, email and password cannot be empty",
      });
    }

    if (String(password).length < 8) {
      return res.status(400).json({
        message: "Password must be at least 8 characters long",
      });
    }

    if (role === "employee" && !normalizedDesignation) {
      return res.status(400).json({
        message: "Designation is required for employee",
      });
    }

    const designationRecord =
      role === "employee" ? await findDesignation(normalizedDesignation) : null;

    if (role === "employee" && !designationRecord) {
      return res.status(400).json({
        message: "Select a valid designation",
      });
    }

    if (
      role === "employee" &&
      grantsUserManagement(designationRecord) &&
      !isSuperAdmin(actor)
    ) {
      return res.status(403).json({
        code: "ELEVATED_DESIGNATION_FORBIDDEN",
        message:
          "Only SuperAdmin can assign designations with user management access",
      });
    }

    // Managers can create only employees below their own level.
    if (
      role === "employee" &&
      !canManageTarget(actor, {
        isSuperAdmin: false,
        designationRef: designationRecord,
      })
    ) {
      return res.status(403).json({
        code: "ELEVATED_DESIGNATION_FORBIDDEN",
        message:
          "You can only create employees with a designation lower than your own management level",
      });
    }

    if (role === "employee" && !/^\d{10}$/.test(normalizedMobileNumber)) {
      return res.status(400).json({
        message: "A valid 10-digit mobile number is required for employee",
      });
    }

    const actorOrganisationId = getActorOrganisationId(actor);
    let targetOrganisationId = organisation ? String(organisation) : "";

    if (!isSuperAdmin(actor) && role === "employee") {
      targetOrganisationId = actorOrganisationId;
    }

    if (!isSuperAdmin(actor) && !actorOrganisationId) {
      return res.status(400).json({
        message: "Your account is not linked to an organisation",
      });
    }

    if (!targetOrganisationId) {
      return res.status(400).json({
        message: "Organisation is required",
      });
    }

    const org = await prisma.organisation.findUnique({
      where: { id: targetOrganisationId },
      select: { id: true, name: true },
    });

    if (!org) {
      return res.status(404).json({
        message: "Organisation not found",
      });
    }

    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { userName: normalizedUserName },
          {
            organisationId: org.id,
            email: normalizedEmail,
          },
        ],
      },
      select: { id: true },
    });

    if (existingUser) {
      return res.status(409).json({
        message: "Username or email already exists in this organisation",
      });
    }

    let employeeIds = [];

    if (role === "client" && assignedEmployee !== undefined) {
      if (!Array.isArray(assignedEmployee)) {
        return res.status(400).json({
          message: "assignedEmployee must be an array of employee IDs",
        });
      }

      employeeIds = [
        ...new Set(assignedEmployee.map((id) => String(id).trim())),
      ];

      if (
        employeeIds.some((id) => !id || id === "undefined" || id === "null")
      ) {
        return res.status(400).json({
          message: "Every assignedEmployee value must be a valid employee ID",
        });
      }

      const employeeOrganisationId = isSuperAdmin(actor)
        ? actorOrganisationId || undefined
        : actorOrganisationId;

      const employees = await prisma.user.findMany({
        where: {
          id: { in: employeeIds },
          role: "employee",
          ...(employeeOrganisationId
            ? { organisationId: employeeOrganisationId }
            : {}),
        },
        select: { id: true },
      });

      if (employees.length !== employeeIds.length) {
        return res.status(400).json({
          message:
            "One or more selected employees are invalid or outside your organisation",
        });
      }
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        name: normalizedName,
        userName: normalizedUserName,
        email: normalizedEmail,
        password: hashedPassword,
        role,
        organisationId: org.id,
        designation: designationRecord ? designationRecord.name : null,
        mobileNumber: role === "employee" ? normalizedMobileNumber : null,

        isSuperAdmin: false,

        // Newly created accounts must change their password after first login.
        mustChangePassword: true,

        ...(role === "client" && employeeIds.length > 0
          ? {
              assignedEmployees: {
                create: employeeIds.map((employeeId) => ({
                  employee: {
                    connect: { id: employeeId },
                  },
                })),
              },
            }
          : {}),
      },
      include: {
        organisation: {
          select: { id: true, name: true },
        },
        designationRef: {
          select: {
            canViewAllTickets: true,
            canAssignTickets: true,
            canManageUsers: true,
            canPublishOffers: true,
            canNotifyEmployees: true,
            name: true,
            managementLevel: true,
          },
        },
        assignedEmployees: {
          include: {
            employee: {
              select: {
                id: true,
                name: true,
                userName: true,
                email: true,
                designation: true,
                mobileNumber: true,
              },
            },
          },
        },
      },
    });

    return res.status(201).json({
      message: "User registered successfully",
      user: serializeUser(user),
    });
  } catch (error) {
    console.error("REGISTER ERROR:", error);

    if (error.code === "P2002") {
      return res.status(409).json({
        message: "A user with this username or email already exists",
      });
    }

    if (error.code === "P2003" || error.code === "P2025") {
      return res.status(400).json({
        message: "Invalid organisation or employee assignment",
      });
    }

    return res.status(500).json({
      message: "Server error",
    });
  }
}

// =====================================================
// LOGIN
// =====================================================

async function login(req, res) {
  try {
    const { userName, password } = req.body;

    if (
      userName === undefined ||
      userName === null ||
      !String(userName).trim() ||
      typeof password !== "string" ||
      !password
    ) {
      return res.status(400).json({
        message: "Username, email, or mobile number and password are required",
      });
    }

    const loginId = String(userName).trim();

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { userName: { equals: loginId } },
          { email: { equals: loginId } },
          { mobileNumber: { equals: loginId } },
        ],
      },
      include: {
        organisation: {
          select: {
            id: true,
            name: true,
          },
        },
        designationRef: {
          select: {
            canViewAllTickets: true,
            canAssignTickets: true,
            canManageUsers: true,
            canPublishOffers: true,
            canNotifyEmployees: true,
            name: true,
            managementLevel: true,
          },
        },
      },
    });

    if (!user) {
      return res.status(401).json({
        message: "Invalid username/email/mobile number or password",
      });
    }

    const passwordCorrect = await bcrypt.compare(password, user.password);

    if (!passwordCorrect) {
      return res.status(401).json({
        message: "Invalid username/email/mobile number or password",
      });
    }

    if (user.isRevoked) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_REVOKED",
        message:
          "Access to this account has been revoked. Please contact your administrator.",
      });
    }

    if (!process.env.JWT_SECRET) {
      console.error("JWT_SECRET is not configured");

      return res.status(500).json({
        message: "Server configuration error",
      });
    }

    const token = jwt.sign(
      {
        id: user.id,
        role: user.role,
        organisation: user.organisation?.id || user.organisationId,
        userName: user.userName,
        email: user.email,
        tokenVersion: user.tokenVersion,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "1d",
      },
    );

    res.cookie("token", token, COOKIE_OPTIONS);

    return res.status(200).json({
      message: "User login successful",
      token,
      user: {
        id: user.id,
        name: user.name,
        userName: user.userName,
        email: user.email,
        mobileNumber: user.mobileNumber ?? null,
        role: user.role,
        organisation: user.organisation
          ? {
              id: user.organisation.id,
              name: user.organisation.name,
            }
          : null,
        designation: user.designation,
        isSuperAdmin: user.isSuperAdmin === true,

        // Frontend uses this flag to show only the password-change screen.
        mustChangePassword: user.mustChangePassword === true,

        permissions: buildUserPermissions(user),
        designationRef: user.designationRef
          ? {
              name: user.designationRef.name || user.designation || null,
              canViewAllTickets: user.designationRef.canViewAllTickets === true,
              canAssignTickets: user.designationRef.canAssignTickets === true,
              canManageUsers: user.designationRef.canManageUsers === true,
              canPublishOffers: user.designationRef.canPublishOffers === true,
              canNotifyEmployees:
                user.designationRef.canNotifyEmployees === true,
              managementLevel: Number(user.designationRef.managementLevel || 0),
            }
          : null,
      },
    });
  } catch (error) {
    console.error("LOGIN ERROR:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
}

// =====================================================
// COMPLETE INITIAL / ADMIN-RESET PASSWORD CHANGE
// =====================================================

async function completeInitialPasswordChange(req, res) {
  try {
    const { newPassword, confirmPassword } = req.body || {};

    if (
      typeof newPassword !== "string" ||
      typeof confirmPassword !== "string" ||
      !newPassword ||
      !confirmPassword
    ) {
      return res.status(400).json({
        success: false,
        message: "New password and confirm password are required",
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters long",
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match",
      });
    }

    // Check JWT configuration before changing the password.
    if (!process.env.JWT_SECRET) {
      console.error("JWT_SECRET is not configured");

      return res.status(500).json({
        success: false,
        message: "Server configuration error",
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: String(req.user.id) },
      select: {
        id: true,
        userName: true,
        email: true,
        role: true,
        organisationId: true,
        tokenVersion: true,
        mustChangePassword: true,
        isRevoked: true,
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    if (user.isRevoked) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_REVOKED",
        message: "Access to this account has been revoked",
      });
    }

    if (!user.mustChangePassword) {
      return res.status(409).json({
        success: false,
        message: "A mandatory password change is not required",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Invalidate old sessions and update the password.
    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        mustChangePassword: false,
        tokenVersion: { increment: 1 },
        fcmToken: null,
      },
      select: {
        id: true,
        userName: true,
        email: true,
        role: true,
        organisationId: true,
        tokenVersion: true,
        mustChangePassword: true,
        isRevoked: true,
      },
    });

    if (updatedUser.isRevoked) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_REVOKED",
        message: "Access to this account has been revoked",
      });
    }

    // Generate a new JWT using the updated tokenVersion.
    const token = jwt.sign(
      {
        id: updatedUser.id,
        role: updatedUser.role,
        organisation: updatedUser.organisationId,
        userName: updatedUser.userName,
        email: updatedUser.email,
        tokenVersion: updatedUser.tokenVersion,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "1d",
      },
    );

    res.cookie("token", token, COOKIE_OPTIONS);

    return res.status(200).json({
      success: true,
      requireLogin: false,
      token,
      message: "Password changed successfully",
    });
  } catch (error) {
    console.error("COMPLETE INITIAL PASSWORD CHANGE ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to change password",
    });
  }
}

// =====================================================
// LOGOUT
// =====================================================

async function logout(req, res) {
  try {
    await prisma.user.update({
      where: {
        id: String(req.user.id),
      },
      data: {
        tokenVersion: {
          increment: 1,
        },
        fcmToken: null,
      },
    });

    res.clearCookie("token", COOKIE_OPTIONS);

    return res.status(200).json({
      success: true,
      message: "Logged out successfully",
    });
  } catch (error) {
    console.error("LOGOUT ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Logout failed",
    });
  }
}

// =====================================================
// GET CURRENT USER
// =====================================================

async function getMe(req, res) {
  try {
    const user = await prisma.user.findUnique({
      where: {
        id: String(req.user.id),
      },
      include: {
        designationRef: {
          select: {
            canViewAllTickets: true,
            canAssignTickets: true,
            canManageUsers: true,
            canPublishOffers: true,
            canNotifyEmployees: true,
            name: true,
            managementLevel: true,
          },
        },
        organisation: {
          select: {
            id: true,
            name: true,
          },
        },
        assignedEmployees: {
          include: {
            employee: {
              select: {
                id: true,
                name: true,
                userName: true,
                email: true,
                designation: true,
                mobileNumber: true,
              },
            },
          },
        },
      },
    });

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    return res.status(200).json({
      message: "User is authenticated",
      user: serializeUser(user),
    });
  } catch (error) {
    console.error("GET ME ERROR:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
}

// =====================================================
// UPDATE PROFILE
// User can update their own profile
// =====================================================

async function updateProfile(req, res) {
  try {
    const { name, userName, email, mobileNumber } = req.body;

    const userId = String(req.user.id);
    const normalizedUserName = String(userName).trim();
    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedName =
      name === undefined || name === null ? undefined : String(name).trim();

    if (normalizedName !== undefined && normalizedName.length > 191) {
      return res.status(400).json({
        message: "Name cannot exceed 191 characters",
      });
    }

    if (!normalizedUserName || !/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
      return res.status(400).json({
        message: "Enter a valid username and email address",
      });
    }

    const normalizedMobileNumber =
      mobileNumber === undefined || mobileNumber === null
        ? undefined
        : String(mobileNumber).trim();

    if (
      normalizedMobileNumber !== undefined &&
      normalizedMobileNumber !== "" &&
      !/^\d{10}$/.test(normalizedMobileNumber)
    ) {
      return res.status(400).json({
        message: "Mobile number must contain exactly 10 digits",
      });
    }

    if (req.user.role === "employee" && normalizedMobileNumber === "") {
      return res.status(400).json({
        message: "A valid 10-digit mobile number is required for employees",
      });
    }

    const existingUser = await prisma.user.findUnique({
      where: {
        id: userId,
      },
    });

    if (!existingUser) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    const duplicate = await prisma.user.findFirst({
      where: {
        id: {
          not: userId,
        },
        OR: [{ userName: normalizedUserName }, { email: normalizedEmail }],
      },
      select: {
        id: true,
      },
    });

    if (duplicate) {
      return res.status(409).json({
        message: "Username or email is already in use",
      });
    }

    const user = await prisma.user.update({
      where: {
        id: userId,
      },
      data: {
        ...(normalizedName !== undefined ? { name: normalizedName } : {}),
        userName: normalizedUserName,
        email: normalizedEmail,
        ...(normalizedMobileNumber !== undefined
          ? {
              mobileNumber: normalizedMobileNumber || null,
            }
          : {}),
      },
      include: {
        organisation: {
          select: {
            id: true,
            name: true,
          },
        },
        designationRef: {
          select: {
            canViewAllTickets: true,
            canAssignTickets: true,
            canManageUsers: true,
            canPublishOffers: true,
            canNotifyEmployees: true,
            name: true,
            managementLevel: true,
          },
        },
        assignedEmployees: {
          include: {
            employee: {
              select: {
                id: true,
                name: true,
                userName: true,
                email: true,
                designation: true,
                mobileNumber: true,
              },
            },
          },
        },
      },
    });

    return res.status(200).json({
      message: "Profile updated successfully",
      user: serializeUser(user),
    });
  } catch (error) {
    console.error("UPDATE PROFILE ERROR:", error);

    if (error.code === "P2002") {
      return res.status(409).json({
        message: "Username or email is already in use",
      });
    }

    return res.status(500).json({
      message: "Failed to update profile",
    });
  }
}

// =====================================================
// UPDATE OWN PASSWORD
// Requires current password
// =====================================================

async function updatePassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        message: "Current password and new password are required",
      });
    }

    if (String(newPassword).length < 8) {
      return res.status(400).json({
        message: "New password must be at least 8 characters long",
      });
    }

    const user = await prisma.user.findUnique({
      where: {
        id: String(req.user.id),
      },
    });

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    const passwordCorrect = await bcrypt.compare(
      currentPassword,
      user.password,
    );

    if (!passwordCorrect) {
      return res.status(401).json({
        message: "Invalid current password",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await prisma.user.update({
      where: {
        id: user.id,
      },
      data: {
        password: hashedPassword,
        mustChangePassword: false,
        tokenVersion: {
          increment: 1,
        },
        fcmToken: null,
      },
    });

    return res.status(200).json({
      message: "Password updated successfully. Please log in again.",
    });
  } catch (error) {
    console.error("UPDATE PASSWORD ERROR:", error);

    return res.status(500).json({
      message: "Failed to update password",
    });
  }
}

// =====================================================
// GET CLIENTS AND EMPLOYEES
// Requires canManageUsers
// =====================================================

async function getUser(req, res) {
  try {
    if (!isManagementUser(req.user)) {
      return res.status(403).json({
        message: "You do not have permission to view user management",
      });
    }

    const superAdmin = isSuperAdmin(req.user);
    const organisationId = getActorOrganisationId(req.user);

    if (!superAdmin && !organisationId) {
      return res.status(400).json({
        message: "Your account is not linked to an organisation",
      });
    }

    const users = await prisma.user.findMany({
      where: manageableUserWhere(organisationId, superAdmin),
      select: {
        id: true,
        name: true,
        userName: true,
        email: true,
        role: true,
        mobileNumber: true,
        designation: true,
        isSuperAdmin: true,
        isRevoked: true,
        revokedAt: true,
        revokedReason: true,
        organisationId: true,
        designationRef: {
          select: {
            canViewAllTickets: true,
            canAssignTickets: true,
            canManageUsers: true,
            canPublishOffers: true,
            canNotifyEmployees: true,
            name: true,
            managementLevel: true,
          },
        },
        organisation: {
          select: {
            id: true,
            name: true,
          },
        },
        assignedEmployees: {
          include: {
            employee: {
              select: {
                id: true,
                name: true,
                userName: true,
                designation: true,
                email: true,
                mobileNumber: true,
              },
            },
          },
        },
      },
      orderBy: {
        userName: "asc",
      },
    });

    // Do not expose SuperAdmin accounts in the management list.
    const visibleUsers = users.filter((user) => user.isSuperAdmin !== true);

    return res.status(200).json({
      message: "Users fetched successfully",
      users: visibleUsers.map(serializeUser),
    });
  } catch (error) {
    console.error("GET USERS ERROR:", error);

    return res.status(500).json({
      message: "Unable to fetch users",
    });
  }
}

// =====================================================
// UPDATE EMPLOYEE OR CLIENT
// PATCH /api/auth/update-user/:userId
// =====================================================

async function updateUser(req, res) {
  try {
    const actor = req.user;

    if (!isManagementUser(actor)) {
      return res.status(403).json({
        message: "You do not have permission to update users",
      });
    }

    const userId = String(req.params.userId || "").trim();

    if (!userId) {
      return res.status(400).json({
        message: "User ID is required",
      });
    }

    // Do not allow role or SuperAdmin status changes here.
    if (
      Object.prototype.hasOwnProperty.call(req.body || {}, "isSuperAdmin") ||
      Object.prototype.hasOwnProperty.call(req.body || {}, "role")
    ) {
      return res.status(403).json({
        message:
          "Role and SuperAdmin status cannot be changed through this endpoint",
      });
    }

    const superAdmin = isSuperAdmin(actor);
    const organisationId = getActorOrganisationId(actor);

    if (!superAdmin && !organisationId) {
      return res.status(400).json({
        message: "Your account is not linked to an organisation",
      });
    }

    const target = await prisma.user.findFirst({
      where: {
        id: userId,
        ...manageableUserWhere(organisationId, superAdmin),
      },
      select: {
        id: true,
        role: true,
        organisationId: true,
        designation: true,
        isSuperAdmin: true,
        designationRef: {
          select: {
            canViewAllTickets: true,
            canAssignTickets: true,
            canManageUsers: true,
            canPublishOffers: true,
            canNotifyEmployees: true,
            name: true,
            managementLevel: true,
          },
        },
      },
    });

    if (!target) {
      return res.status(404).json({
        message:
          "User not found, or you do not have permission to update this user",
      });
    }

    // Strict hierarchy enforcement.
    if (!canManageTarget(actor, target)) {
      return managementDenied(res);
    }

    const {
      name,
      userName,
      email,
      mobileNumber,
      designation,
      assignedEmployee,
      password,
    } = req.body || {};

    const data = {};

    if (name !== undefined) {
      const value = String(name).trim();

      if (!value) {
        return res.status(400).json({
          message: "Name cannot be empty",
        });
      }

      if (value.length > 191) {
        return res.status(400).json({
          message: "Name cannot exceed 191 characters",
        });
      }

      data.name = value;
    }

    if (userName !== undefined) {
      const value = String(userName).trim();

      if (!value) {
        return res.status(400).json({
          message: "Username cannot be empty",
        });
      }

      data.userName = value;
    }

    if (email !== undefined) {
      const value = String(email).trim().toLowerCase();

      if (!value || !/^\S+@\S+\.\S+$/.test(value)) {
        return res.status(400).json({
          message: "Enter a valid email address",
        });
      }

      data.email = value;
    }

    if (mobileNumber !== undefined) {
      const value = mobileNumber === null ? "" : String(mobileNumber).trim();

      if (value && !/^\d{10}$/.test(value)) {
        return res.status(400).json({
          message: "Mobile number must contain exactly 10 digits",
        });
      }

      if (target.role === "employee" && !value) {
        return res.status(400).json({
          message: "A valid 10-digit mobile number is required for employees",
        });
      }

      data.mobileNumber = value || null;
    }

    if (password !== undefined && password !== "") {
      if (!superAdmin && !["client", "employee"].includes(target.role)) {
        return res.status(403).json({
          code: "PASSWORD_CHANGE_FORBIDDEN",
          message:
            "You can change passwords only for client accounts and junior employees",
        });
      }

      if (typeof password !== "string" || !password.trim()) {
        return res.status(400).json({
          message: "Password must be a valid non-empty string",
        });
      }

      if (password.length < 8) {
        return res.status(400).json({
          message: "Password must be at least 8 characters long",
        });
      }

      data.password = await bcrypt.hash(password, 10);

      // Force the user to choose a new password after an admin reset.
      data.mustChangePassword = true;

      // Invalidate existing sessions and clear the stored push token.
      data.tokenVersion = {
        increment: 1,
      };

      data.fcmToken = null;
    }

    if (designation !== undefined) {
      if (target.role !== "employee") {
        return res.status(400).json({
          message: "Designation can only be changed for employees",
        });
      }

      const designationRecord = await findDesignation(designation);

      if (!designationRecord) {
        return res.status(400).json({
          message: "Select a valid designation",
        });
      }

      if (grantsUserManagement(designationRecord) && !superAdmin) {
        return res.status(403).json({
          code: "ELEVATED_DESIGNATION_FORBIDDEN",
          message:
            "Only SuperAdmin can assign designations with user management access",
        });
      }

      // Prevent promotion to an equal or higher level.
      if (
        !canManageTarget(actor, {
          ...target,
          isSuperAdmin: false,
          designationRef: designationRecord,
        })
      ) {
        return res.status(403).json({
          code: "ELEVATED_DESIGNATION_FORBIDDEN",
          message:
            "You can only assign a designation lower than your own management level",
        });
      }

      data.designation = designationRecord.name;
    }

    if (assignedEmployee !== undefined) {
      if (target.role !== "client" || !Array.isArray(assignedEmployee)) {
        return res.status(400).json({
          message: "assignedEmployee must be an array for a client",
        });
      }

      const employeeIds = [
        ...new Set(assignedEmployee.map((id) => String(id).trim())),
      ];

      if (
        employeeIds.some((id) => !id || id === "undefined" || id === "null")
      ) {
        return res.status(400).json({
          message: "Every assigned employee ID must be valid",
        });
      }

      const validEmployees = await prisma.user.findMany({
        where: {
          id: {
            in: employeeIds,
          },
          role: "employee",
          ...(superAdmin ? {} : { organisationId }),
        },
        select: {
          id: true,
        },
      });

      if (validEmployees.length !== employeeIds.length) {
        return res.status(400).json({
          message:
            "One or more employees are invalid or outside your organisation",
        });
      }

      data.assignedEmployees = {
        deleteMany: {},
        ...(employeeIds.length > 0
          ? {
              create: employeeIds.map((employeeId) => ({
                employee: {
                  connect: {
                    id: employeeId,
                  },
                },
              })),
            }
          : {}),
      };
    }

    if (Object.keys(data).length === 0) {
      return res.status(400).json({
        message: "Provide at least one field to update",
      });
    }

    if (data.userName !== undefined || data.email !== undefined) {
      const duplicateOr = [];

      if (data.userName !== undefined) {
        duplicateOr.push({
          userName: data.userName,
        });
      }

      if (data.email !== undefined) {
        duplicateOr.push({
          email: data.email,
          organisationId: target.organisationId,
        });
      }

      const duplicate = await prisma.user.findFirst({
        where: {
          id: {
            not: target.id,
          },
          OR: duplicateOr,
        },
        select: {
          id: true,
        },
      });

      if (duplicate) {
        return res.status(409).json({
          message: "Username or email is already in use",
        });
      }
    }

    const updatedUser = await prisma.user.update({
      where: {
        id: target.id,
      },
      data,
      include: {
        organisation: {
          select: {
            id: true,
            name: true,
          },
        },
        designationRef: {
          select: {
            canViewAllTickets: true,
            canAssignTickets: true,
            canManageUsers: true,
            canPublishOffers: true,
            canNotifyEmployees: true,
            name: true,
            managementLevel: true,
          },
        },
        assignedEmployees: {
          include: {
            employee: {
              select: {
                id: true,
                name: true,
                userName: true,
                email: true,
                mobileNumber: true,
                designation: true,
              },
            },
          },
        },
      },
    });

    return res.status(200).json({
      message: `${
        target.role === "employee" ? "Employee" : "Client"
      } details updated successfully`,
      user: serializeUser(updatedUser),
    });
  } catch (error) {
    console.error("UPDATE USER ERROR:", error);

    if (error.code === "P2002") {
      return res.status(409).json({
        message: "Username or email is already in use",
      });
    }

    if (error.code === "P2025" || error.code === "P2003") {
      return res.status(400).json({
        message: "Invalid user or employee assignment",
      });
    }

    return res.status(500).json({
      message: "Failed to update user details",
    });
  }
}

// =====================================================
// SAVE FCM TOKEN
// =====================================================

async function saveFcmToken(req, res) {
  try {
    const { fcmToken } = req.body;

    if (typeof fcmToken !== "string" || !fcmToken.trim()) {
      return res.status(400).json({
        success: false,
        message: "A valid FCM token is required",
      });
    }

    await prisma.user.update({
      where: {
        id: String(req.user.id),
      },
      data: {
        fcmToken: fcmToken.trim(),
      },
    });

    return res.status(200).json({
      success: true,
      message: "FCM token saved",
    });
  } catch (error) {
    console.error("FCM TOKEN ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to save FCM token",
    });
  }
}

// =====================================================
// GET EMPLOYEES
// Requires canManageUsers
// =====================================================

async function getEmployees(req, res) {
  try {
    if (!isManagementUser(req.user)) {
      return res.status(403).json({
        message: "You do not have permission to view employee records",
      });
    }

    const superAdmin = isSuperAdmin(req.user);
    const organisationId = getActorOrganisationId(req.user);

    if (!superAdmin && !organisationId) {
      return res.status(400).json({
        message: "Your account is not linked to an organisation",
      });
    }

    const employees = await prisma.user.findMany({
      where: {
        role: "employee",
        ...(superAdmin ? {} : { organisationId }),
        isSuperAdmin: false,
      },
      select: {
        id: true,
        name: true,
        userName: true,
        email: true,
        mobileNumber: true,
        designation: true,
        isSuperAdmin: true,
        designationRef: {
          select: {
            canViewAllTickets: true,
            canAssignTickets: true,
            canManageUsers: true,
            canPublishOffers: true,
            canNotifyEmployees: true,
            name: true,
            managementLevel: true,
          },
        },
        organisation: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: {
        userName: "asc",
      },
    });

    return res.status(200).json({
      message: "Employees fetched successfully",
      employees: employees.map(serializeUser),
    });
  } catch (error) {
    console.error("GET EMPLOYEES ERROR:", error);

    return res.status(500).json({
      message: "Unable to fetch employees",
    });
  }
}

// =====================================================
// ACCOUNT ACCESS REVOCATION HELPERS
// =====================================================

async function findManageableUser(userId, actor) {
  const superAdmin = isSuperAdmin(actor);
  const organisationId = getActorOrganisationId(actor);

  return prisma.user.findFirst({
    where: {
      id: userId,
      ...manageableUserWhere(organisationId, superAdmin),
    },
    select: {
      id: true,
      name: true,
      userName: true,
      role: true,
      organisationId: true,
      isSuperAdmin: true,
      isRevoked: true,
      revokedAt: true,
      revokedReason: true,
      designationRef: {
        select: {
          canViewAllTickets: true,
          canAssignTickets: true,
          canManageUsers: true,
          canPublishOffers: true,
          canNotifyEmployees: true,
          name: true,
          managementLevel: true,
        },
      },
    },
  });
}

// =====================================================
// REVOKE USER ACCESS
// SuperAdmin or manager of a lower-level account
// =====================================================

async function revokeUser(req, res) {
  try {
    const actor = req.user;

    if (!isManagementUser(actor)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to revoke account access",
      });
    }

    const userId = String(req.params.userId || "").trim();

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "User ID is required",
      });
    }

    const target = await findManageableUser(userId, actor);

    if (!target) {
      return res.status(404).json({
        success: false,
        message:
          "User not found, or you do not have permission to manage this user",
      });
    }

    // Strict hierarchy check.
    if (!canManageTarget(actor, target)) {
      return managementDenied(res);
    }

    if (target.isRevoked) {
      return res.status(200).json({
        success: true,
        message: "This account's access is already revoked",
        user: target,
      });
    }

    const reason =
      typeof req.body?.reason === "string"
        ? req.body.reason.trim().slice(0, 500)
        : "";

    const user = await prisma.user.update({
      where: {
        id: target.id,
      },
      data: {
        isRevoked: true,
        revokedAt: new Date(),
        revokedReason: reason || null,
        tokenVersion: {
          increment: 1,
        },
        fcmToken: null,
      },
      select: {
        id: true,
        userName: true,
        role: true,
        isRevoked: true,
        revokedAt: true,
        revokedReason: true,
      },
    });

    return res.status(200).json({
      success: true,
      message: "User access revoked successfully",
      user,
    });
  } catch (error) {
    console.error("REVOKE USER ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to revoke account access",
    });
  }
}

// =====================================================
// RESTORE USER ACCESS
// SuperAdmin or manager of a lower-level account
// =====================================================

async function restoreUser(req, res) {
  try {
    const actor = req.user;

    if (!isManagementUser(actor)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to restore account access",
      });
    }

    const userId = String(req.params.userId || "").trim();

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "User ID is required",
      });
    }

    const target = await findManageableUser(userId, actor);

    if (!target) {
      return res.status(404).json({
        success: false,
        message:
          "User not found, or you do not have permission to manage this user",
      });
    }

    // Strict hierarchy check.
    if (!canManageTarget(actor, target)) {
      return managementDenied(res);
    }

    if (!target.isRevoked) {
      return res.status(200).json({
        success: true,
        message: "This account is already active",
        user: target,
      });
    }

    const user = await prisma.user.update({
      where: {
        id: target.id,
      },
      data: {
        isRevoked: false,
        revokedAt: null,
        revokedReason: null,
        tokenVersion: {
          increment: 1,
        },
        fcmToken: null,
      },
      select: {
        id: true,
        userName: true,
        role: true,
        isRevoked: true,
        revokedAt: true,
        revokedReason: true,
      },
    });

    return res.status(200).json({
      success: true,
      message: "User access restored successfully",
      user,
    });
  } catch (error) {
    console.error("RESTORE USER ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to restore user access",
    });
  }
}

// =====================================================
// EXPORTS
// =====================================================

module.exports = {
  register,
  login,
  logout,
  getMe,
  updateProfile,
  updatePassword,
  completeInitialPasswordChange,
  getUser,
  updateUser,
  saveFcmToken,
  getEmployees,
  revokeUser,
  restoreUser,
};
