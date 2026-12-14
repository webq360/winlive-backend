import { Request, Response } from 'express';
import { Employee } from '../models/Employee';
import { Admin } from '../models/Admin';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';

// Types
interface CreateEmployeeRequest {
  name: string;
  mobileNumber: string;
  email: string;
  password: string;
  confirmPassword: string;
  role: 'RJ_CO_DIRECTOR' | 'GM' | 'AGM' | 'OFFICIAL_ADMIN';
  permissions?: string[];
}

// Create Employee
export const createEmployee = async (req: Request, res: Response) => {
  try {
    const { name, mobileNumber, email, password, confirmPassword, role, permissions }: CreateEmployeeRequest = req.body;

    // Validation
    if (!name || !mobileNumber || !email || !password || !confirmPassword || !role) {
      return res.status(400).json({
        success: false,
        message: 'All fields are required',
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Passwords do not match',
      });
    }

    // Check if employee already exists
    const existingEmployee = await Employee.findOne({
      $or: [{ email: email.toLowerCase() }, { mobileNumber }],
    });

    if (existingEmployee) {
      return res.status(409).json({
        success: false,
        message: 'Employee with this email or mobile number already exists',
      });
    }

    // Create new employee
    const employee = new Employee({
      name,
      mobileNumber,
      email: email.toLowerCase(),
      password,
      role,
      permissions: Array.isArray(permissions) ? permissions : [],
      isActive: true,
      createdBy: (req as any).user?.id || 'admin', // Assuming auth middleware sets req.user
    });

    await employee.save();

    return res.status(201).json({
      success: true,
      message: 'Employee created successfully',
      data: employee.toJSON(),
    });
  } catch (error: any) {
    console.error('Create Employee Error:', error);

    // Handle validation errors
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors)
        .map((e: any) => e.message)
        .join(', ');
      return res.status(400).json({
        success: false,
        message: messages,
      });
    }

    // Handle duplicate key errors
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      return res.status(409).json({
        success: false,
        message: `An employee with this ${field} already exists`,
      });
    }

    return res.status(500).json({
      success: false,
      message: 'Failed to create employee',
      error: error.message,
    });
  }
};

// Get Employees by Role
export const getEmployeesByRole = async (req: Request, res: Response) => {
  try {
    const { role, page = 1, pageSize = 20, search = '', status } = req.query;

    if (!role) {
      return res.status(400).json({
        success: false,
        message: 'Role is required',
      });
    }

    const validRoles = ['RJ_CO_DIRECTOR', 'GM', 'AGM', 'OFFICIAL_ADMIN'];
    if (!validRoles.includes(role as string)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role',
      });
    }

    // Build search filter
    const searchFilter = search
      ? {
          $or: [
            { name: { $regex: search, $options: 'i' } },
            { email: { $regex: search, $options: 'i' } },
            { mobileNumber: { $regex: search, $options: 'i' } },
          ],
        }
      : {};

    // Status filter
    const statusFilter: any = {};
    if (status === 'active') {
      statusFilter.isActive = true;
    } else if (status === 'inactive') {
      statusFilter.isActive = false;
    }

    const filter = {
      role,
      deletedAt: null,
      ...statusFilter,
      ...searchFilter,
    };

    const pageNum = Math.max(1, parseInt(page as string) || 1);
    const pageSizeNum = Math.max(1, Math.min(100, parseInt(pageSize as string) || 20));
    const skip = (pageNum - 1) * pageSizeNum;

    const employees = await Employee.find(filter)
      .select('-password -loginTokens')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSizeNum);

    const total = await Employee.countDocuments(filter);

    // Compute real-time statistics
    const totalAll = await Employee.countDocuments({ role, deletedAt: null });
    const activeCount = await Employee.countDocuments({ role, deletedAt: null, isActive: true });
    const inactiveCount = await Employee.countDocuments({ role, deletedAt: null, isActive: false });
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const recentActiveCount = await Employee.countDocuments({
      role,
      deletedAt: null,
      lastLoginAt: { $gte: sevenDaysAgo },
    });

    return res.status(200).json({
      success: true,
      data: employees,
      stats: {
        total: totalAll,
        active: activeCount,
        inactive: inactiveCount,
        recentActive: recentActiveCount,
      },
      pagination: {
        total,
        page: pageNum,
        pageSize: pageSizeNum,
        pages: Math.ceil(total / pageSizeNum),
      },
    });
  } catch (error: any) {
    console.error('Get Employees Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch employees',
      error: error.message,
    });
  }
};

// Get Single Employee
export const getEmployeeSession = async (req: Request, res: Response) => {
  const identity = (req as Request & { user?: { id: string; type?: string } }).user;
  if (identity?.type !== 'employee' || !identity.id) {
    return res.status(401).json({ success: false, message: 'Employee sign-in required' });
  }
  try {
    const employee = await Employee.findOne({ _id: identity.id, deletedAt: null, isActive: true })
      .select('name email mobileNumber role permissions isActive lastLoginAt createdAt')
      .lean();
    if (!employee) {
      return res.status(403).json({ success: false, message: 'Employee account is unavailable' });
    }
    res.set('Cache-Control', 'private, no-store');
    return res.json({ success: true, data: employee });
  } catch (error) {
    console.error('Loading employee session failed:', error);
    return res.status(500).json({ success: false, message: 'Could not load employee session' });
  }
};

const directoryRoles = new Map([
  ['gm', 'GM'], ['agm', 'AGM'], ['rjCoDirector', 'RJ_CO_DIRECTOR'], ['officialAdmin', 'OFFICIAL_ADMIN'],
]);

export const getEmployeeModule = async (req: Request, res: Response) => {
  const identity = (req as Request & { user?: { id: string; type?: string } }).user;
  if (identity?.type !== 'employee' || !identity.id) {
    return res.status(401).json({ success: false, message: 'Employee sign-in required' });
  }
  const { moduleKey } = req.params;
  try {
    const employee = await Employee.findOne({ _id: identity.id, deletedAt: null, isActive: true })
      .select('permissions').lean();
    const permissions = employee?.permissions?.filter(
      (permission) => permission === moduleKey || permission.startsWith(`${moduleKey}:`)
    ) ?? [];
    if (permissions.length === 0) {
      return res.status(403).json({ success: false, message: 'This module is not assigned to your account' });
    }
    const role = directoryRoles.get(moduleKey);
    const canView = permissions.includes(moduleKey) || permissions.includes(`${moduleKey}:view`);
    const directory = role && canView
      ? await Employee.find({ role, deletedAt: null }).select('name email isActive').sort({ name: 1 }).limit(50).lean()
      : null;
    res.set('Cache-Control', 'private, no-store');
    return res.json({ success: true, data: { permissions, directory } });
  } catch (error) {
    console.error('Loading employee module failed:', error);
    return res.status(500).json({ success: false, message: 'Could not load employee module' });
  }
};

export const getEmployeeById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const employee = await Employee.findById(id).select('-password -loginTokens');

    if (!employee || employee.deletedAt) {
      return res.status(404).json({
        success: false,
        message: 'Employee not found',
      });
    }

    return res.status(200).json({
      success: true,
      data: employee,
    });
  } catch (error: any) {
    console.error('Get Employee Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch employee',
      error: error.message,
    });
  }
};

// Update Employee
export const updateEmployee = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { name, mobileNumber, email, isActive, password, permissions } = req.body;

    const employee = await Employee.findById(id);

    if (!employee || employee.deletedAt) {
      return res.status(404).json({
        success: false,
        message: 'Employee not found',
      });
    }

    // Check if email or mobile already exists (for other employees)
    if (email && email !== employee.email) {
      const existingEmail = await Employee.findOne({
        email: email.toLowerCase(),
        _id: { $ne: id },
      });
      if (existingEmail) {
        return res.status(409).json({
          success: false,
          message: 'Email already in use',
        });
      }
    }

    if (mobileNumber && mobileNumber !== employee.mobileNumber) {
      const existingMobile = await Employee.findOne({
        mobileNumber,
        _id: { $ne: id },
      });
      if (existingMobile) {
        return res.status(409).json({
          success: false,
          message: 'Mobile number already in use',
        });
      }
    }

    // Update fields
    if (name) employee.name = name;
    if (email) employee.email = email.toLowerCase();
    if (mobileNumber) employee.mobileNumber = mobileNumber;
    if (typeof isActive === 'boolean') employee.isActive = isActive;
    if (Array.isArray(permissions)) employee.permissions = permissions;
    if (password && password.trim().length > 0) {
      employee.password = password.trim();
    }
    employee.updatedBy = (req as any).user?.id || 'admin';

    await employee.save();

    return res.status(200).json({
      success: true,
      message: 'Employee updated successfully',
      data: employee.toJSON(),
    });
  } catch (error: any) {
    console.error('Update Employee Error:', error);

    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors)
        .map((e: any) => e.message)
        .join(', ');
      return res.status(400).json({
        success: false,
        message: messages,
      });
    }

    return res.status(500).json({
      success: false,
      message: 'Failed to update employee',
      error: error.message,
    });
  }
};

// Toggle Employee Status
export const toggleEmployeeStatus = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const employee = await Employee.findById(id);

    if (!employee || employee.deletedAt) {
      return res.status(404).json({
        success: false,
        message: 'Employee not found',
      });
    }

    employee.isActive = !employee.isActive;
    employee.updatedBy = (req as any).user?.id || 'admin';
    await employee.save();

    return res.status(200).json({
      success: true,
      message: `Employee ${employee.isActive ? 'activated' : 'deactivated'} successfully`,
      data: {
        id: employee._id,
        name: employee.name,
        isActive: employee.isActive,
      },
    });
  } catch (error: any) {
    console.error('Toggle Status Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to toggle employee status',
      error: error.message,
    });
  }
};

// Generate Login Link
export const generateLoginLink = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const employee = await Employee.findById(id);

    if (!employee || employee.deletedAt) {
      return res.status(404).json({
        success: false,
        message: 'Employee not found',
      });
    }

    if (!employee.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Cannot generate login link for inactive employee',
      });
    }

    // Generate random token
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    // Add to loginTokens array
    if (!employee.loginTokens) {
      employee.loginTokens = [];
    }

    employee.loginTokens.push({
      token,
      expiresAt,
      createdAt: new Date(),
      isUsed: false,
    });

    await employee.save();

    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const loginLink = `${frontendUrl}/employee-login?token=${token}&role=${employee.role}`;

    return res.status(200).json({
      success: true,
      message: 'Login link generated',
      data: {
        loginLink,
        token,
        expiresAt,
        expiresIn: '24 hours',
      },
    });
  } catch (error: any) {
    console.error('Generate Login Link Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to generate login link',
      error: error.message,
    });
  }
};

// Verify Login Token
export const verifyLoginToken = async (req: Request, res: Response) => {
  try {
    const { token } = req.body;

    if (!token) {
      return res.status(400).json({
        success: false,
        message: 'Token is required',
      });
    }

    // Find employee with this token
    const employee = await Employee.findOne({
      'loginTokens.token': token,
      deletedAt: null,
    });

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: 'Invalid or expired token',
      });
    }

    if (!employee.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Employee account is inactive',
      });
    }

    // Find the specific token
    const loginToken = employee.loginTokens?.find((lt) => lt.token === token);

    if (!loginToken) {
      return res.status(404).json({
        success: false,
        message: 'Token not found',
      });
    }

    // Check if token is expired
    if (new Date() > loginToken.expiresAt) {
      return res.status(401).json({
        success: false,
        message: 'Token has expired',
      });
    }

    // Check if token already used
    if (loginToken.isUsed) {
      return res.status(401).json({
        success: false,
        message: 'Token has already been used',
      });
    }

    // Mark token as used
    if (employee.loginTokens) {
      const tokenIndex = employee.loginTokens.findIndex((lt) => lt.token === token);
      if (tokenIndex !== -1) {
        employee.loginTokens[tokenIndex].isUsed = true;
        employee.loginTokens[tokenIndex].usedAt = new Date();
      }
    }

    // Update last login
    employee.lastLoginAt = new Date();
    await employee.save();

    // Generate JWT tokens
    const accessToken = jwt.sign(
      {
        id: employee._id,
        email: employee.email,
        role: employee.role,
        type: 'employee',
      },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '7d' }
    );

    const refreshToken = jwt.sign(
      {
        id: employee._id,
        type: 'employee',
      },
      process.env.JWT_REFRESH_SECRET || 'your-refresh-secret',
      { expiresIn: '30d' }
    );

    return res.status(200).json({
      success: true,
      message: 'Login successful',
      data: {
        accessToken,
        refreshToken,
        employee: {
          _id: employee._id,
          id: employee._id,
          name: employee.name,
          email: employee.email,
          role: employee.role,
          mobileNumber: employee.mobileNumber,
          permissions: employee.permissions || [],
          isActive: employee.isActive,
          lastLoginAt: employee.lastLoginAt,
          createdAt: employee.createdAt,
        },
      },
    });
  } catch (error: any) {
    console.error('Verify Token Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to verify token',
      error: error.message,
    });
  }
};

// Delete Employee (Soft Delete)
export const deleteEmployee = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const employee = await Employee.findById(id);

    if (!employee || employee.deletedAt) {
      return res.status(404).json({
        success: false,
        message: 'Employee not found',
      });
    }

    employee.deletedAt = new Date();
    employee.updatedBy = (req as any).user?.id || 'admin';
    await employee.save();

    return res.status(200).json({
      success: true,
      message: 'Employee deleted successfully',
    });
  } catch (error: any) {
    console.error('Delete Employee Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete employee',
      error: error.message,
    });
  }
};

// One-Click Login (Super Admin only - works regardless of employee active/suspended status)
export const oneClickLogin = async (req: Request, res: Response) => {
  try {
    const requesterId = (req as any).user?.id;
    const requesterRole = (req as any).user?.role;

    let isAuthorizedSuperAdmin = requesterRole === 'superadmin';
    if (!isAuthorizedSuperAdmin && requesterId) {
      const adminDoc = await Admin.findById(requesterId).select('role');
      if (adminDoc && (adminDoc.role === 'superadmin' || adminDoc.role === 'admin')) {
        isAuthorizedSuperAdmin = true;
      }
    }

    if (!isAuthorizedSuperAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Only Super Admin can perform one-click portal login',
      });
    }

    const { id } = req.params;

    const employee = await Employee.findById(id);

    if (!employee || employee.deletedAt) {
      return res.status(404).json({
        success: false,
        message: 'Employee not found',
      });
    }

    // Update last login
    employee.lastLoginAt = new Date();
    await employee.save();

    // Generate JWT tokens
    const accessToken = jwt.sign(
      {
        id: employee._id,
        email: employee.email,
        role: employee.role,
        type: 'employee',
      },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '7d' }
    );

    const refreshToken = jwt.sign(
      {
        id: employee._id,
        type: 'employee',
      },
      process.env.JWT_REFRESH_SECRET || 'your-refresh-secret',
      { expiresIn: '30d' }
    );

    return res.status(200).json({
      success: true,
      message: 'One-click login successful',
      data: {
        accessToken,
        refreshToken,
        employee: {
          _id: employee._id,
          id: employee._id,
          name: employee.name,
          email: employee.email,
          role: employee.role,
          mobileNumber: employee.mobileNumber,
          permissions: employee.permissions || [],
          isActive: employee.isActive,
          lastLoginAt: employee.lastLoginAt,
          createdAt: employee.createdAt,
        },
      },
    });
  } catch (error: any) {
    console.error('One-Click Login Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to perform one-click login',
      error: error.message,
    });
  }
};

// Employee Email/Mobile + Password Login
export const employeeLogin = async (req: Request, res: Response) => {
  try {
    const { identifier, password } = req.body;

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email/mobile number and password are required',
      });
    }

    const trimmedIdentifier = String(identifier).trim();
    const cleanedPhone = trimmedIdentifier.replace(/[\s-]/g, '').replace(/^\+?88/, '');
    const employee = await Employee.findOne({
      deletedAt: null,
      $or: [
        { email: trimmedIdentifier.toLowerCase() },
        { mobileNumber: trimmedIdentifier },
        { mobileNumber: cleanedPhone },
      ],
    }).select('+password');

    if (!employee) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    if (!employee.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Your employee account is suspended. Please contact admin.',
      });
    }

    const isMatch = await employee.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    employee.lastLoginAt = new Date();
    await employee.save();

    const accessToken = jwt.sign(
      {
        id: employee._id,
        email: employee.email,
        role: employee.role,
        permissions: employee.permissions || [],
        type: 'employee',
      },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '7d' }
    );

    const refreshToken = jwt.sign(
      {
        id: employee._id,
        type: 'employee',
      },
      process.env.JWT_REFRESH_SECRET || 'your-refresh-secret',
      { expiresIn: '30d' }
    );

    return res.status(200).json({
      success: true,
      message: 'Login successful',
      data: {
        accessToken,
        refreshToken,
        employee: {
          _id: employee._id,
          id: employee._id,
          name: employee.name,
          email: employee.email,
          role: employee.role,
          mobileNumber: employee.mobileNumber,
          permissions: employee.permissions || [],
          isActive: employee.isActive,
          lastLoginAt: employee.lastLoginAt,
          createdAt: employee.createdAt,
        },
      },
    });
  } catch (error: any) {
    console.error('Employee Login Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to login',
      error: error.message,
    });
  }
};
