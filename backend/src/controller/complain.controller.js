const prisma = require("../config/prisma");
const { uploadImage } = require("../services/imagekitService");
const { getSignedImageUrl } = require("../services/fileService");
const { notifyUsers } = require("../services/fcmService");

// =====================================================
// ACCESS RULES
// -----------------------------------------------------
// admin                         : every ticket
// employee, canViewAllTickets   : every ticket (CEO, CTO, etc.)
// employee, other designations  : tickets explicitly assigned to them
// client                        : tickets they raised
//
// Assignment permissions:
// admin                         : can assign/unassign
// employee, canAssignTickets    : can assign/unassign (CEO/CTO)
// other employees               : cannot assign/unassign
// =====================================================

const complaintInclude = {
  user: {
    select: {
      id: true,
      userName: true,
      email: true,
      mobileNumber: true,
    },
  },
  organisation: {
    select: {
      id: true,
      name: true,
      orgType: true,
    },
  },
  assignedEmployee: {
    select: {
      id: true,
      userName: true,
      email: true,
      mobileNumber: true,
      designation: true,
    },
  },
  status: {
    select: {
      id: true,
      code: true,
      name: true,
      sortOrder: true,
      isFinal: true,
    },
  },
  images: {
    select: {
      id: true,
      fileName: true,
    },
  },
};

// Older app builds send these values.
const LEGACY_STATUS_CODES = {
  in_progress: "in-progress",
  resolved: "work-completed",
};

const recipientSelect = {
  id: true,
  role: true,
  fcmToken: true,
};

function getUserId(user) {
  const id = user?.id ?? user?._id;
  return id ? String(id) : null;
}

function canViewAllTickets(user) {
  return (
    user?.role === "admin" || Boolean(user?.permissions?.canViewAllTickets)
  );
}

function canAssignTickets(user) {
  return user?.role === "admin" || Boolean(user?.permissions?.canAssignTickets);
}

// =====================================================
// TICKET ACCESS FILTER
// =====================================================

function getAccessWhere(user) {
  const userId = getUserId(user);

  if (!userId) {
    return null;
  }

  // Admin, CEO, CTO and other permitted designations
  // can view every ticket.
  if (canViewAllTickets(user)) {
    return {};
  }

  // Employees can see tickets assigned directly to them.
  // Client mapping alone does not grant access to a ticket.
  if (user?.role === "employee") {
    return {
      assignedEmployeeId: userId,
    };
  }

  // Clients can see only tickets created by themselves.
  if (user?.role === "client") {
    return {
      userId,
    };
  }

  return null;
}

// Find a ticket only if the logged-in user has access to it.
async function findAccessibleComplaint(user, id) {
  const accessWhere = getAccessWhere(user);

  if (!accessWhere) {
    return null;
  }

  return prisma.complaint.findFirst({
    where: {
      AND: [{ id }, accessWhere],
    },
    include: complaintInclude,
  });
}

// =====================================================
// DATE FILTER HELPERS
// =====================================================

function isValidDateString(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

// Optional list filters:
// ?status=pending&from=2026-10-01&to=2026-10-31&clientId=...
//
// Dates are calendar days in IST.
function getListFilters(query) {
  const filters = [];
  const { status, from, to, clientId } = query || {};

  if (typeof status === "string" && status && status !== "all") {
    filters.push({
      status: {
        code: LEGACY_STATUS_CODES[status] || status,
      },
    });
  }

  if (isValidDateString(from)) {
    filters.push({
      createdAt: {
        gte: new Date(`${from}T00:00:00.000+05:30`),
      },
    });
  }

  if (isValidDateString(to)) {
    filters.push({
      createdAt: {
        lte: new Date(`${to}T23:59:59.999+05:30`),
      },
    });
  }

  if (typeof clientId === "string" && clientId.trim()) {
    filters.push({
      userId: clientId.trim(),
    });
  }

  return filters;
}

// =====================================================
// STATUS HELPER
// =====================================================

async function findStatus({ statusId, status }) {
  if (statusId !== undefined && statusId !== null && statusId !== "") {
    const id = Number(statusId);

    if (!Number.isInteger(id)) {
      return null;
    }

    return prisma.ticketStatus.findUnique({
      where: { id },
    });
  }

  if (typeof status === "string" && status.trim()) {
    const code = status.trim();

    return prisma.ticketStatus.findUnique({
      where: {
        code: LEGACY_STATUS_CODES[code] || code,
      },
    });
  }

  return null;
}

// =====================================================
// GET EMPLOYEES MAPPED TO A CLIENT
// =====================================================

async function getClientEmployees(clientId) {
  const assignments = await prisma.userAssignment.findMany({
    where: {
      clientId,
      employee: {
        role: "employee",
        isRevoked: false,
      },
    },
    select: {
      employee: {
        select: recipientSelect,
      },
    },
  });

  return assignments.map((assignment) => assignment.employee);
}

// =====================================================
// FORMAT COMPLAINT RESPONSE
// =====================================================

async function formatComplaint(complaint) {
  if (!complaint) {
    return null;
  }

  const {
    userId,
    organisationId,
    assignedEmployeeId,
    images,
    user,
    organisation,
    assignedEmployee,
    status,
    statusId,
    ...rest
  } = complaint;

  const formattedImages = await Promise.all(
    (images || []).map(async (image) => ({
      ...image,
      _id: image.id,
      url: await getSignedImageUrl(image.fileName),
    })),
  );

  return {
    ...rest,

    _id: complaint.id,

    // Status remains a string code for compatibility.
    status: status?.code ?? null,

    statusId,
    statusName: status?.name ?? null,
    statusDetails: status || null,

    user: user
      ? {
          ...user,
          _id: user.id,
        }
      : userId,

    organisation: organisation
      ? {
          ...organisation,
          _id: organisation.id,
        }
      : organisationId,

    assignedEmployeeId: assignedEmployeeId || null,

    assignedEmployee: assignedEmployee
      ? {
          ...assignedEmployee,
          _id: assignedEmployee.id,
        }
      : null,

    image: formattedImages,
  };
}

// =====================================================
// STATUS CHANGE NOTIFICATION
// =====================================================

async function notifyStatusChange({ complaint, statusName, actorId }) {
  const [client, assignee, admins, superAdmins, management, customerCare] =
    await Promise.all([
      // Always notify the client who raised the ticket.
      prisma.user.findFirst({
        where: { id: complaint.userId, isRevoked: false },
        select: recipientSelect,
      }),

      // Notify only the employee currently assigned to this ticket.
      complaint.assignedEmployeeId
        ? prisma.user.findFirst({
            where: {
              id: complaint.assignedEmployeeId,
              isRevoked: false,
            },
            select: recipientSelect,
          })
        : null,

      // All active Admin accounts.
      prisma.user.findMany({
        where: { role: "admin", isRevoked: false },
        select: recipientSelect,
      }),

      // Active SuperAdmin accounts.
      prisma.user.findMany({
        where: { isSuperAdmin: true, isRevoked: false },
        select: recipientSelect,
      }),

      // CEO, CTO and other management designations with global ticket access.
      prisma.user.findMany({
        where: {
          role: "employee",
          isRevoked: false,
          designationRef: { is: { canViewAllTickets: true } },
        },
        select: recipientSelect,
      }),

      // Customer Care employees, including legacy designation records.
      prisma.user.findMany({
        where: {
          role: "employee",
          isRevoked: false,
          OR: [
            { designationRef: { is: { name: "Customer Care" } } },
            { designation: "Customer Care" },
          ],
        },
        select: recipientSelect,
      }),
    ]);

  // Remove the person who changed the status and deduplicate users
  // who may match more than one recipient group.
  const uniqueRecipients = new Map();

  for (const recipient of [
    client,
    assignee,
    ...admins,
    ...superAdmins,
    ...management,
    ...customerCare,
  ]) {
    if (recipient?.id && String(recipient.id) !== String(actorId)) {
      uniqueRecipients.set(String(recipient.id), recipient);
    }
  }

  const organisationName =
    complaint.organisation?.name || "Unknown Organisation";

  await notifyUsers([...uniqueRecipients.values()], {
    title: "Ticket Status Updated",
    body: `${organisationName} ${complaint.module} module was updated`,
    type: "STATUS_UPDATE",
    complaintId: complaint.id,
  });
}

// =====================================================
// STATUS CHANGE PERMISSION
// =====================================================

// Only the assigned employee, Admin, SuperAdmin, management
// employees with canViewAllTickets, and Customer Care may
// change a ticket status.

async function canChangeTicketStatus(user, complaint) {
  const actorId = getUserId(user);

  if (!actorId) return false;

  if (user?.role === "admin" || user?.isSuperAdmin === true) {
    return true;
  }

  // An employee assigned to this exact ticket may change its status.
  if (
    user?.role === "employee" &&
    complaint?.assignedEmployeeId &&
    String(complaint.assignedEmployeeId) === actorId
  ) {
    return true;
  }

  if (user?.role !== "employee") return false;

  // Check persisted designation permissions/name rather than
  // trusting a possibly stale permission object on the JWT.
  const privilegedEmployee = await prisma.user.findFirst({
    where: {
      id: actorId,
      isRevoked: false,
      role: "employee",
      OR: [
        { designationRef: { is: { canViewAllTickets: true } } },
        { designationRef: { is: { name: "Customer Care" } } },
        { designation: "Customer Care" },
      ],
    },
    select: { id: true },
  });

  return Boolean(privilegedEmployee);
}

// =====================================================
// TICKET STATUSES
// GET /complain/statuses
// =====================================================

async function getStatuses(req, res) {
  try {
    const statuses = await prisma.ticketStatus.findMany({
      orderBy: {
        sortOrder: "asc",
      },
      select: {
        id: true,
        code: true,
        name: true,
        sortOrder: true,
        isFinal: true,
      },
    });

    return res.status(200).json({
      statuses,
    });
  } catch (error) {
    console.error("Get ticket statuses error:", error);

    return res.status(500).json({
      message: "Unable to fetch ticket statuses",
    });
  }
}

// =====================================================
// CREATE COMPLAINT
// POST /complain
// =====================================================

async function complain(req, res) {
  try {
    const { module, problem } = req.body;

    if (
      typeof module !== "string" ||
      !module.trim() ||
      typeof problem !== "string" ||
      !problem.trim()
    ) {
      return res.status(400).json({
        message: "Module and problem are required",
      });
    }

    const userId = getUserId(req.user);

    if (req.user?.role !== "client" || !userId) {
      return res.status(403).json({
        message: "Only clients can create a ticket",
      });
    }

    const [user, pendingStatus] = await Promise.all([
      prisma.user.findUnique({
        where: {
          id: userId,
        },
        select: {
          id: true,
          userName: true,
          organisationId: true,
        },
      }),

      prisma.ticketStatus.findUnique({
        where: {
          code: "pending",
        },
      }),
    ]);

    if (!user) {
      return res.status(403).json({
        message: "Only clients can create a ticket",
      });
    }

    if (!pendingStatus) {
      throw new Error("Ticket status 'pending' is not seeded");
    }

    // Attachments are optional.
    // Store file names instead of permanent public URLs.
    const uploadedImages = [];

    for (const file of req.files || []) {
      if (!file.buffer || !file.originalname) {
        return res.status(400).json({
          message: "Invalid ticket attachment",
        });
      }

      let result;

      try {
        result = await uploadImage(file.buffer, file.originalname);
      } catch (uploadError) {
        return res.status(400).json({
          message: uploadError.message || "Invalid ticket attachment",
        });
      }

      if (!result?.fileName) {
        throw new Error("Image upload did not return a file name");
      }

      uploadedImages.push({
        fileName: result.fileName,
      });
    }

    const complaint = await prisma.complaint.create({
      data: {
        module: module.trim(),
        problem: problem.trim(),
        userId,
        organisationId: user.organisationId,
        statusId: pendingStatus.id,

        images: {
          create: uploadedImages,
        },

        // Keep ticket creation in the activity timeline.
        activityLogs: {
          create: {
            actorId: userId,
            previousStatus: null,
            newStatus: pendingStatus.code,
            remark: "Ticket created",
          },
        },
      },
      include: complaintInclude,
    });

    // =====================================================
    // NOTIFY SUPERADMIN, CEO/CTO AND CUSTOMER CARE
    // Do not notify employees merely because they are mapped
    // to this client. They receive a notification when assigned.
    // =====================================================

    try {
      const [superAdmins, management, customerCare] = await Promise.all([
        // Active SuperAdmin accounts.
        prisma.user.findMany({
          where: {
            isSuperAdmin: true,
            isRevoked: false,
          },
          select: recipientSelect,
        }),

        // CEO, CTO and other employees with permission
        // to view all tickets.
        prisma.user.findMany({
          where: {
            role: "employee",
            isRevoked: false,
            designationRef: {
              is: {
                canViewAllTickets: true,
              },
            },
          },
          select: recipientSelect,
        }),

        // Customer Care employees.
        prisma.user.findMany({
          where: {
            role: "employee",
            isRevoked: false,
            OR: [
              {
                designationRef: {
                  is: {
                    name: "Customer Care",
                  },
                },
              },
              {
                designation: "Customer Care",
              },
            ],
          },
          select: recipientSelect,
        }),
      ]);

      // notifyUsers handles duplicate recipient IDs.
      await notifyUsers([...superAdmins, ...management, ...customerCare], {
        title: "New Ticket Created",
        body: `${
          user.userName || "A client"
        } raised a ticket: ${complaint.module}`,
        type: "NEW_TICKET",
        complaintId: complaint.id,
      });
    } catch (notificationError) {
      console.error("Complaint notification error:", notificationError.message);
    }

    return res.status(201).json({
      message: "Complaint registered successfully",
      complaint: await formatComplaint(complaint),
    });
  } catch (error) {
    console.error("Complaint creation error:", error);

    return res.status(500).json({
      message: "Server error while creating complaint",
    });
  }
}

// =====================================================
// GET COMPLAINTS
// GET /complain/getcomplain?status=&from=&to=&clientId=
// =====================================================

async function getComplain(req, res) {
  try {
    const accessWhere = getAccessWhere(req.user);

    if (!accessWhere) {
      return res.status(403).json({
        message: "You are not authorized to view complaints",
      });
    }

    const complaints = await prisma.complaint.findMany({
      where: {
        AND: [accessWhere, ...getListFilters(req.query)],
      },

      include: complaintInclude,

      orderBy: {
        createdAt: "desc",
      },
    });

    const formattedComplaints = await Promise.all(
      complaints.map(formatComplaint),
    );

    return res.status(200).json({
      complains: formattedComplaints,
    });
  } catch (error) {
    console.error("Get complaints error:", error);

    return res.status(500).json({
      message: "Unable to fetch complaints",
    });
  }
}

// =====================================================
// UPDATE COMPLAINT STATUS / ADD REMARK
// PATCH /complain/update-status/:id
//
// Supported request bodies:
//
// Status only:
// { "status": "in-progress" }
//
// Remark only:
// { "remark": "Started investigating the issue." }
//
// Both:
// {
//   "status": "in-progress",
//   "remark": "Started investigating the issue."
// }
//
// Also supports the older statusId request format.
// =====================================================

async function updateComplaintStatus(req, res) {
  try {
    const { id } = req.params;
    const actorId = getUserId(req.user);
    const body = req.body || {};

    if (!actorId) {
      return res.status(401).json({
        message: "Authentication is required to update ticket",
      });
    }

    const hasStatusId =
      Object.prototype.hasOwnProperty.call(body, "statusId") &&
      body.statusId !== undefined &&
      body.statusId !== null &&
      body.statusId !== "";

    const hasStatus =
      Object.prototype.hasOwnProperty.call(body, "status") &&
      body.status !== undefined &&
      body.status !== null &&
      body.status !== "";

    const hasStatusUpdate = hasStatusId || hasStatus;

    if (
      Object.prototype.hasOwnProperty.call(body, "remark") &&
      body.remark !== undefined &&
      body.remark !== null &&
      typeof body.remark !== "string"
    ) {
      return res.status(400).json({
        message: "Remark must be a text value",
      });
    }

    const remark = typeof body.remark === "string" ? body.remark.trim() : "";

    if (!hasStatusUpdate && !remark) {
      return res.status(400).json({
        message: "Provide a new status, a remark, or both",
      });
    }

    const nextStatus = hasStatusUpdate ? await findStatus(body) : null;

    if (hasStatusUpdate && !nextStatus) {
      return res.status(400).json({
        message: "Invalid complaint status",
      });
    }

    // Customer Care can update tickets without receiving general
    // permission to list every ticket in the application.
    const complaint = await prisma.complaint.findUnique({
      where: { id },
      include: complaintInclude,
    });

    if (!complaint) {
      return res.status(404).json({
        message: "Complaint not found",
      });
    }

    const allowedToUpdate = await canChangeTicketStatus(req.user, complaint);

    if (!allowedToUpdate) {
      return res.status(403).json({
        message:
          "Only the assigned employee, CEO, CTO, Customer Care, Admin or SuperAdmin can update this ticket",
      });
    }

    const statusChanged =
      Boolean(nextStatus) && complaint.statusId !== nextStatus.id;

    // A repeated status with no remark is not a meaningful update.
    if (!statusChanged && !remark) {
      return res.status(400).json({
        message:
          "The status is already up to date. Add a remark to log an update.",
      });
    }

    const updatedComplaint = await prisma.$transaction(async (tx) => {
      if (statusChanged) {
        await tx.complaint.update({
          where: { id },
          data: { statusId: nextStatus.id },
        });
      }

      // Every update gets its own row. Status snapshot fields are null
      // for a remark-only update.
      await tx.ticketActivityLog.create({
        data: {
          complaintId: id,
          actorId,
          previousStatus: statusChanged
            ? (complaint.status?.code ?? null)
            : null,
          newStatus: statusChanged ? nextStatus.code : null,
          remark: remark || null,
        },
      });

      return tx.complaint.findUnique({
        where: { id },
        include: complaintInclude,
      });
    });

    // Preserve existing notification behavior: notify only on a real
    // status change, not on remark-only activity.
    if (statusChanged) {
      try {
        await notifyStatusChange({
          complaint: updatedComplaint,
          statusName: nextStatus.name,
          actorId,
        });
      } catch (notificationError) {
        console.error("Status notification error:", notificationError.message);
      }
    }

    return res.status(200).json({
      message: statusChanged
        ? "Ticket updated successfully"
        : "Ticket remark added successfully",
      complaint: await formatComplaint(updatedComplaint),
    });
  } catch (error) {
    console.error("Ticket update error:", error);

    return res.status(500).json({
      message: "Server error while updating ticket",
    });
  }
}

// =====================================================
// GET TICKET ACTIVITY HISTORY
// GET /complain/:id/activity
// =====================================================

async function getTicketActivity(req, res) {
  try {
    const { id } = req.params;
    const actorId = getUserId(req.user);

    if (!actorId) {
      return res.status(401).json({
        message: "Authentication is required to view ticket history",
      });
    }

    const complaint = await prisma.complaint.findUnique({
      where: { id },
      select: {
        id: true,
        assignedEmployeeId: true,
      },
    });

    if (!complaint) {
      return res.status(404).json({
        message: "Complaint not found",
      });
    }

    // Standard visibility applies. Customer Care also retains access
    // to history for tickets they are permitted to update.
    let hasAccess = Boolean(await findAccessibleComplaint(req.user, id));

    if (!hasAccess) {
      hasAccess = await canChangeTicketStatus(req.user, complaint);
    }

    if (!hasAccess) {
      return res.status(403).json({
        message: "You are not authorized to view this ticket history",
      });
    }

    const activityLogs = await prisma.ticketActivityLog.findMany({
      where: { complaintId: id },
      include: {
        actor: {
          select: {
            id: true,
            userName: true,
            name: true,
            designation: true,
            role: true,
          },
        },
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    return res.status(200).json({
      message: "Ticket activity fetched successfully",
      activity: activityLogs.map((log) => ({
        ...log,
        _id: log.id,
        actor: log.actor
          ? {
              ...log.actor,
              _id: log.actor.id,
            }
          : null,
      })),
    });
  } catch (error) {
    console.error("Get ticket activity error:", error);

    return res.status(500).json({
      message: "Unable to fetch ticket activity",
    });
  }
}

// =====================================================
// EMPLOYEES WHO CAN BE ASSIGNED A TICKET
// GET /complain/:id/assignable-employees
// =====================================================

// An employee can work on a ticket when they are mapped
// to the client, or when their designation already grants
// access to every ticket.
async function getAssignableEmployees(complaint) {
  return prisma.user.findMany({
    where: {
      role: "employee",
      isRevoked: false,

      OR: [
        {
          assignedToClients: {
            some: {
              clientId: complaint.userId,
            },
          },
        },

        {
          designationRef: {
            is: {
              canViewAllTickets: true,
            },
          },
        },
      ],
    },

    select: {
      id: true,
      userName: true,
      email: true,
      designation: true,

      assignedToClients: {
        where: {
          clientId: complaint.userId,
        },

        select: {
          clientId: true,
        },
      },
    },

    orderBy: {
      userName: "asc",
    },
  });
}

async function listAssignableEmployees(req, res) {
  try {
    if (!canAssignTickets(req.user)) {
      return res.status(403).json({
        message: "You are not authorized to assign tickets",
      });
    }

    const complaint = await findAccessibleComplaint(req.user, req.params.id);

    if (!complaint) {
      return res.status(404).json({
        message: "Complaint not found",
      });
    }

    const employees = await getAssignableEmployees(complaint);

    return res.status(200).json({
      employees: employees.map(({ assignedToClients, ...employee }) => ({
        ...employee,
        _id: employee.id,
        mappedToClient: assignedToClients.length > 0,
      })),
    });
  } catch (error) {
    console.error("Assignable employees error:", error);

    return res.status(500).json({
      message: "Unable to fetch employees",
    });
  }
}

// =====================================================
// ASSIGN COMPLAINT TO EMPLOYEE
// PATCH /complain/:id/assign
// { employeeId } (null to unassign)
//
// Admins and designations with canAssignTickets
// =====================================================

async function assignComplaint(req, res) {
  try {
    const { id } = req.params;
    const { employeeId } = req.body || {};
    const actorId = getUserId(req.user);

    if (!canAssignTickets(req.user)) {
      return res.status(403).json({
        message: "You are not authorized to assign tickets",
      });
    }

    if (
      employeeId !== null &&
      (typeof employeeId !== "string" || !employeeId)
    ) {
      return res.status(400).json({
        message: "employeeId is required",
      });
    }

    const complaint = await findAccessibleComplaint(req.user, id);

    if (!complaint) {
      return res.status(404).json({
        message: "Complaint not found",
      });
    }

    let employee = null;

    if (employeeId) {
      const assignable = await getAssignableEmployees(complaint);

      employee = assignable.find((item) => item.id === employeeId);

      if (!employee) {
        return res.status(400).json({
          message:
            "This employee cannot work on this client's tickets. Map the employee to the client first.",
        });
      }
    }

    // Moving between Pending and Assigned follows
    // the assignment.
    const statusCode = complaint.status?.code;
    let nextStatus = null;

    if (employee && statusCode === "pending") {
      nextStatus = await prisma.ticketStatus.findUnique({
        where: {
          code: "assigned",
        },
      });
    } else if (!employee && statusCode === "assigned") {
      nextStatus = await prisma.ticketStatus.findUnique({
        where: {
          code: "pending",
        },
      });
    }

    const assignmentRemark = employee
      ? `Ticket assigned to ${employee.userName || "an employee"}`
      : "Ticket unassigned";

    const updatedComplaint = await prisma.$transaction(async (tx) => {
      const updated = await tx.complaint.update({
        where: { id },
        data: {
          assignedEmployeeId: employee ? employee.id : null,
          ...(nextStatus ? { statusId: nextStatus.id } : {}),
        },
        include: complaintInclude,
      });

      // Assignment changes are also recorded in the ticket timeline.
      await tx.ticketActivityLog.create({
        data: {
          complaintId: id,
          actorId,
          previousStatus: nextStatus ? (complaint.status?.code ?? null) : null,
          newStatus: nextStatus ? nextStatus.code : null,
          remark: assignmentRemark,
        },
      });

      return updated;
    });

    // Send assignment and status notifications.
    try {
      if (employee && employee.id !== actorId) {
        const recipient = await prisma.user.findUnique({
          where: {
            id: employee.id,
          },

          select: recipientSelect,
        });

        await notifyUsers([recipient], {
          title: "Ticket Assigned to You",
          body: `A ticket has been assigned to you: ${updatedComplaint.module}`,
          type: "NEW_TICKET",
          complaintId: complaint.id,
        });
      }

      if (nextStatus) {
        await notifyStatusChange({
          complaint: updatedComplaint,
          statusName: nextStatus.name,
          actorId,
        });
      }
    } catch (notificationError) {
      console.error(
        "Assignment notification error:",
        notificationError.message,
      );
    }

    return res.status(200).json({
      message: employee
        ? "Complaint assigned successfully"
        : "Complaint unassigned successfully",

      complaint: await formatComplaint(updatedComplaint),
    });
  } catch (error) {
    console.error("Assign complaint error:", error);

    return res.status(500).json({
      message: "Server error while assigning complaint",
    });
  }
}

// =====================================================
// SEARCH COMPLAINTS
// GET /complain/search?q=searchValue
// =====================================================

async function searchComplaint(req, res) {
  try {
    const { q } = req.query;

    if (typeof q !== "string" || !q.trim()) {
      return res.status(400).json({
        message: "Search query is required",
      });
    }

    const searchText = q.trim();

    const accessWhere = getAccessWhere(req.user);

    if (!accessWhere) {
      return res.status(403).json({
        message: "You are not authorized to search complaints",
      });
    }

    const complaints = await prisma.complaint.findMany({
      where: {
        AND: [
          accessWhere,
          {
            OR: [
              // Search by module
              {
                module: {
                  contains: searchText,
                },
              },

              // Search by problem description
              {
                problem: {
                  contains: searchText,
                },
              },

              // Search by organisation name
              {
                organisation: {
                  is: {
                    name: {
                      contains: searchText,
                    },
                  },
                },
              },
            ],
          },
        ],
      },

      include: complaintInclude,

      orderBy: {
        createdAt: "desc",
      },

      take: 100,
    });

    const formattedComplaints = await Promise.all(
      complaints.map(formatComplaint),
    );

    return res.status(200).json({
      message: "Complaint fetched successfully",
      complaint: formattedComplaints,
    });
  } catch (error) {
    console.error("Complaint search error:", error);

    return res.status(500).json({
      message: "Unable to search complaints",
    });
  }
}
// =====================================================
// DEVELOPER WORK REPORT
// GET /complain/reports/developers
// GET /complain/reports/developer-work
// =====================================================

function canViewDeveloperReports(user) {
  return (
    user?.role === "admin" ||
    user?.isSuperAdmin === true ||
    Boolean(user?.permissions?.canViewAllTickets) ||
    Boolean(user?.permissions?.canManageUsers)
  );
}

// GET /complain/reports/developers
// Returns active employees whose designation is Developer.
async function getReportDevelopers(req, res) {
  try {
    if (!canViewDeveloperReports(req.user)) {
      return res.status(403).json({
        message: "You are not authorized to view developer reports",
      });
    }

    const developers = await prisma.user.findMany({
      where: {
        role: "employee",
        isRevoked: false,
        OR: [
          {
            designationRef: {
              is: {
                name: "Developer",
              },
            },
          },
          {
            designation: "Developer",
          },
        ],
      },
      select: {
        id: true,
        userName: true,
        name: true,
        email: true,
        designation: true,
        designationRef: {
          select: {
            name: true,
          },
        },
      },
      orderBy: {
        userName: "asc",
      },
    });

    return res.status(200).json({
      message: "Developers fetched successfully",
      developers: developers.map((developer) => ({
        ...developer,
        _id: developer.id,
        designation:
          developer.designationRef?.name ||
          developer.designation ||
          "Developer",
      })),
    });
  } catch (error) {
    console.error("Get report developers error:", error);

    return res.status(500).json({
      message: "Unable to fetch developers",
    });
  }
}

// GET /complain/reports/developer-work
// Query: employeeId, from, to
// Dates are interpreted as IST calendar dates.
async function getDeveloperWorkReport(req, res) {
  try {
    if (!canViewDeveloperReports(req.user)) {
      return res.status(403).json({
        message: "You are not authorized to view developer reports",
      });
    }

    const { employeeId, from, to } = req.query;

    if (
      typeof employeeId !== "string" ||
      !employeeId.trim() ||
      !isValidDateString(from) ||
      !isValidDateString(to)
    ) {
      return res.status(400).json({
        message:
          "A valid employeeId, from date, and to date are required. Use YYYY-MM-DD for dates.",
      });
    }

    if (from > to) {
      return res.status(400).json({
        message: "From date cannot be later than to date",
      });
    }

    const developer = await prisma.user.findFirst({
      where: {
        id: employeeId.trim(),
        role: "employee",
        isRevoked: false,
        OR: [
          {
            designationRef: {
              is: {
                name: "Developer",
              },
            },
          },
          {
            designation: "Developer",
          },
        ],
      },
      select: {
        id: true,
        userName: true,
        name: true,
        email: true,
        designation: true,
        designationRef: {
          select: {
            name: true,
          },
        },
      },
    });

    if (!developer) {
      return res.status(404).json({
        message: "Developer not found",
      });
    }

    const startDate = new Date(`${from}T00:00:00.000+05:30`);
    const endDate = new Date(`${to}T23:59:59.999+05:30`);

    // Fetch only activity entries containing actual remarks.
    // Each remark is stored as a separate TicketActivityLog row.
    const activityLogs = await prisma.ticketActivityLog.findMany({
      where: {
        actorId: developer.id,
        createdAt: {
          gte: startDate,
          lte: endDate,
        },
        remark: {
          not: null,
        },
      },
      include: {
        actor: {
          select: {
            id: true,
            userName: true,
            name: true,
            designation: true,
            role: true,
          },
        },
        complaint: {
          select: {
            id: true,
            module: true,
            problem: true,
            createdAt: true,
            assignedEmployeeId: true,
            status: {
              select: {
                code: true,
                name: true,
              },
            },
          },
        },
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    // Ignore empty remarks and group the remaining work updates by ticket.
    const workActivities = activityLogs.filter(
      (log) => typeof log.remark === "string" && log.remark.trim().length > 0,
    );

    const ticketMap = new Map();

    for (const log of workActivities) {
      if (!log.complaint) continue;

      const ticketId = log.complaint.id;

      if (!ticketMap.has(ticketId)) {
        ticketMap.set(ticketId, {
          ticketId,
          _id: ticketId,
          module: log.complaint.module,
          problem: log.complaint.problem,
          ticketCreatedAt: log.complaint.createdAt,
          currentStatus: log.complaint.status || null,
          activities: [],
        });
      }

      ticketMap.get(ticketId).activities.push({
        id: log.id,
        _id: log.id,
        remark: log.remark.trim(),
        previousStatus: log.previousStatus,
        newStatus: log.newStatus,
        createdAt: log.createdAt,
        actor: log.actor
          ? {
              ...log.actor,
              _id: log.actor.id,
            }
          : null,
      });
    }

    const tickets = Array.from(ticketMap.values());

    const totalUpdates = workActivities.filter(
      (log) => typeof log.remark === "string" && log.remark.trim().length > 0,
    ).length;

    return res.status(200).json({
      message: "Developer work report generated successfully",

      developer: {
        ...developer,
        _id: developer.id,
        designation:
          developer.designationRef?.name ||
          developer.designation ||
          "Developer",
      },

      filters: {
        from,
        to,
      },

      summary: {
        totalUpdates,
        totalTickets: tickets.length,
      },

      tickets,

      // Also return a flat activity list for clients that need
      // to display or export updates without grouping by ticket.
      activities: workActivities.map((log) => ({
        id: log.id,
        _id: log.id,
        complaintId: log.complaintId,
        remark: log.remark.trim(),
        previousStatus: log.previousStatus,
        newStatus: log.newStatus,
        createdAt: log.createdAt,
        actor: log.actor
          ? {
              ...log.actor,
              _id: log.actor.id,
            }
          : null,
        complaint: log.complaint
          ? {
              ...log.complaint,
              _id: log.complaint.id,
            }
          : null,
      })),
    });
  } catch (error) {
    console.error("Developer work report error:", error);

    return res.status(500).json({
      message: "Unable to generate developer work report",
    });
  }
}

// =====================================================
// EXPORT CONTROLLERS
// =====================================================

module.exports = {
  getStatuses,
  complain,
  getComplain,
  updateComplaintStatus,
  getTicketActivity,
  listAssignableEmployees,
  assignComplaint,
  searchComplaint,
  getReportDevelopers,
  getDeveloperWorkReport,
};
