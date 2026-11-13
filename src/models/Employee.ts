import mongoose, { Schema, Document } from 'mongoose';
import bcrypt from 'bcryptjs';

export interface IEmployeeLoginToken {
  token: string;
  expiresAt: Date;
  createdAt: Date;
  usedAt?: Date;
  isUsed: boolean;
}

export interface IEmployeeDocument extends Document {
  name: string;
  mobileNumber: string;
  email: string;
  password: string;
  role: 'RJ_CO_DIRECTOR' | 'GM' | 'AGM' | 'OFFICIAL_ADMIN';
  isActive: boolean;
  loginTokens?: IEmployeeLoginToken[];
  lastLoginAt?: Date;
  createdBy?: string;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date | null;
  comparePassword(password: string): Promise<boolean>;
}

const employeeLoginTokenSchema = new Schema<IEmployeeLoginToken>({
  token: {
    type: String,
    required: true,
  },
  expiresAt: {
    type: Date,
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  usedAt: {
    type: Date,
    default: null,
  },
  isUsed: {
    type: Boolean,
    default: false,
  },
});

const employeeSchema = new Schema<IEmployeeDocument>(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [3, 'Name must be at least 3 characters'],
      maxlength: [100, 'Name must not exceed 100 characters'],
    },
    mobileNumber: {
      type: String,
      required: [true, 'Mobile number is required'],
      unique: true,
      trim: true,
      match: [/^01[0-9]{9}$/, 'Please provide a valid Bangladesh mobile number'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/, 'Please provide a valid email'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [8, 'Password must be at least 8 characters'],
      select: false,
    },
    role: {
      type: String,
      enum: {
        values: ['RJ_CO_DIRECTOR', 'GM', 'AGM', 'OFFICIAL_ADMIN'],
        message: 'Role must be RJ_CO_DIRECTOR, GM, AGM, or OFFICIAL_ADMIN',
      },
      required: [true, 'Role is required'],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    loginTokens: [employeeLoginTokenSchema],
    lastLoginAt: {
      type: Date,
      default: null,
    },
    createdBy: {
      type: String,
      default: null,
    },
    updatedBy: {
      type: String,
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Compound unique index for email and role
employeeSchema.index({ email: 1, role: 1 }, { unique: true, sparse: true });

// Index for filtering active employees
employeeSchema.index({ isActive: 1, role: 1 });

// Hash password before saving
employeeSchema.pre<IEmployeeDocument>('save', async function (next) {
  if (!this.isModified('password')) {
    return next();
  }

  try {
    // Check password strength
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
    if (!passwordRegex.test(this.password)) {
      throw new Error(
        'Password must contain at least 8 characters, 1 uppercase, 1 lowercase, 1 number, and 1 special character'
      );
    }

    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error as Error);
  }
});

// Method to compare passwords
employeeSchema.methods.comparePassword = async function (password: string): Promise<boolean> {
  return await bcrypt.compare(password, this.password);
};

// Method to hash token for storage
employeeSchema.statics.hashToken = async function (token: string): Promise<string> {
  return await bcrypt.hash(token, 10);
};

// Remove sensitive fields from JSON response
employeeSchema.methods.toJSON = function () {
  const employee = this.toObject();
  delete employee.password;
  // Don't expose login tokens
  if (employee.loginTokens) {
    employee.loginTokens = [];
  }
  return employee;
};

export const Employee = mongoose.model<IEmployeeDocument>('Employee', employeeSchema);
