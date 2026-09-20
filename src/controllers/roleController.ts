import { Request, Response } from 'express';
import { Role } from '../models/Role';
import { Staff } from '../models/Staff';
import bcrypt from 'bcryptjs';

/* ==========================================================================
   Access Role Controllers
   ========================================================================== */

export const getRoles = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, search } = req.query;
    const query: Record<string, any> = {};

    if (status && status !== 'all') {
      query.status = status;
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim(), 'i');
      query.$or = [{ name: searchRegex }, { description: searchRegex }];
    }

    const roles = await Role.find(query).sort({ createdAt: -1 });
    const formatted = roles.map((r) => ({
      ...r.toObject(),
      id: r._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching roles:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getRoleById = async (req: Request, res: Response): Promise<void> => {
  try {
    const role = await Role.findById(req.params.id);
    if (!role) {
      res.status(404).json({ success: false, message: 'Role not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...role.toObject(),
        id: role._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createRole = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, description, permissions, status } = req.body;

    if (!name || name.trim() === '') {
      res.status(400).json({ success: false, message: 'Role Name is required' });
      return;
    }

    const existingRole = await Role.findOne({ name: name.trim() });
    if (existingRole) {
      res.status(400).json({ success: false, message: 'A role with this name already exists' });
      return;
    }

    const newRole = new Role({
      name: name.trim(),
      description: description || '',
      permissions: Array.isArray(permissions) ? permissions : [],
      status: status || 'active',
    });

    await newRole.save();

    res.status(201).json({
      success: true,
      message: 'Role created successfully',
      data: {
        ...newRole.toObject(),
        id: newRole._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating role:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateRole = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name, description, permissions, status } = req.body;

    const role = await Role.findById(id);
    if (!role) {
      res.status(404).json({ success: false, message: 'Role not found' });
      return;
    }

    if (name && name.trim() !== role.name) {
      const existing = await Role.findOne({ name: name.trim(), _id: { $ne: id } });
      if (existing) {
        res.status(400).json({ success: false, message: 'A role with this name already exists' });
        return;
      }
      role.name = name.trim();
    }

    if (description !== undefined) role.description = description;
    if (permissions !== undefined && Array.isArray(permissions)) role.permissions = permissions;
    if (status !== undefined) role.status = status;

    await role.save();

    // Also update any staff members with this role's name if changed
    if (name) {
      await Staff.updateMany({ roleId: role._id }, { roleName: role.name });
    }

    res.status(200).json({
      success: true,
      message: 'Role updated successfully',
      data: {
        ...role.toObject(),
        id: role._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating role:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteRole = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const role = await Role.findById(id);

    if (!role) {
      res.status(404).json({ success: false, message: 'Role not found' });
      return;
    }

    // Check if any staff are assigned to this role
    const assignedStaffCount = await Staff.countDocuments({ roleId: id });
    if (assignedStaffCount > 0) {
      res.status(400).json({
        success: false,
        message: `Cannot delete this role because ${assignedStaffCount} staff member(s) are assigned to it. Please reassign them first.`,
      });
      return;
    }

    await Role.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: 'Role deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting role:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/* ==========================================================================
   Staff Controllers
   ========================================================================== */

export const getStaffs = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, roleId, search } = req.query;
    const query: Record<string, any> = {};

    if (status && status !== 'all') {
      query.status = status;
    }
    if (roleId && roleId !== 'all') {
      query.roleId = roleId;
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim(), 'i');
      query.$or = [
        { name: searchRegex },
        { email: searchRegex },
        { roleName: searchRegex },
        { phone: searchRegex },
      ];
    }

    const staffs = await Staff.find(query).sort({ createdAt: -1 });
    const formatted = staffs.map((s) => ({
      ...s.toObject(),
      id: s._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching staff list:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getStaffById = async (req: Request, res: Response): Promise<void> => {
  try {
    const staff = await Staff.findById(req.params.id);
    if (!staff) {
      res.status(404).json({ success: false, message: 'Staff member not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...staff.toObject(),
        id: staff._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createStaff = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, password, roleId, roleName, avatar, phone, status } = req.body;

    if (!name || name.trim() === '') {
      res.status(400).json({ success: false, message: 'Staff Name is required' });
      return;
    }

    if (!email || email.trim() === '') {
      res.status(400).json({ success: false, message: 'Email is required' });
      return;
    }

    if (!password || password.length < 6) {
      res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
      return;
    }

    const existingStaff = await Staff.findOne({ email: email.trim().toLowerCase() });
    if (existingStaff) {
      res.status(400).json({ success: false, message: 'A staff member with this email already exists' });
      return;
    }

    let finalRoleName = roleName || 'Admin';
    if (roleId) {
      const foundRole = await Role.findById(roleId);
      if (foundRole) {
        finalRoleName = foundRole.name;
      }
    }

    const newStaff = new Staff({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password,
      roleId: roleId || undefined,
      roleName: finalRoleName,
      avatar: avatar || '',
      phone: phone || '',
      status: status || 'active',
    });

    await newStaff.save();

    const responseData = newStaff.toObject();
    delete (responseData as any).password;

    res.status(201).json({
      success: true,
      message: 'Staff member created successfully',
      data: {
        ...responseData,
        id: newStaff._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating staff:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateStaff = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name, email, password, roleId, roleName, avatar, phone, status } = req.body;

    const staff = await Staff.findById(id);
    if (!staff) {
      res.status(404).json({ success: false, message: 'Staff member not found' });
      return;
    }

    if (email && email.trim().toLowerCase() !== staff.email) {
      const existing = await Staff.findOne({ email: email.trim().toLowerCase(), _id: { $ne: id } });
      if (existing) {
        res.status(400).json({ success: false, message: 'Email is already taken by another staff member' });
        return;
      }
      staff.email = email.trim().toLowerCase();
    }

    if (name) staff.name = name.trim();
    if (phone !== undefined) staff.phone = phone.trim();
    if (avatar !== undefined) staff.avatar = avatar.trim();
    if (status !== undefined) staff.status = status;

    if (roleId) {
      staff.roleId = roleId;
      const foundRole = await Role.findById(roleId);
      if (foundRole) staff.roleName = foundRole.name;
    } else if (roleName) {
      staff.roleName = roleName;
    }

    if (password && password.trim().length >= 6) {
      const salt = await bcrypt.genSalt(10);
      staff.password = await bcrypt.hash(password, salt);
    }

    await staff.save();

    const responseData = staff.toObject();
    delete (responseData as any).password;

    res.status(200).json({
      success: true,
      message: 'Staff member updated successfully',
      data: {
        ...responseData,
        id: staff._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating staff:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteStaff = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const staff = await Staff.findByIdAndDelete(id);

    if (!staff) {
      res.status(404).json({ success: false, message: 'Staff member not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Staff member deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting staff:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

