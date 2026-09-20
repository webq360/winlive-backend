import mongoose, { Document, Schema } from 'mongoose';

export interface IModulePermission {
  moduleKey: string;
  moduleName: string;
  section: string;
  actions: string[]; // e.g. ['list', 'create', 'edit', 'delete']
}

export interface IRole extends Document {
  name: string;
  description?: string;
  permissions: IModulePermission[];
  status: 'active' | 'inactive';
  isSystem?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const modulePermissionSchema = new Schema<IModulePermission>(
  {
    moduleKey: { type: String, required: true },
    moduleName: { type: String, required: true },
    section: { type: String, required: true },
    actions: { type: [String], default: [] },
  },
  { _id: false }
);

const roleSchema = new Schema<IRole>(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    permissions: {
      type: [modulePermissionSchema],
      default: [],
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
    },
    isSystem: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

export const Role = mongoose.model<IRole>('Role', roleSchema);

