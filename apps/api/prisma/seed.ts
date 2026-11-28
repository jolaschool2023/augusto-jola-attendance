/* eslint-disable no-console */
import { PrismaClient, type Prisma } from '@prisma/client';
import { hash } from '@node-rs/argon2';
import { Algorithm } from '@node-rs/argon2';
import {
  ALL_PERMISSIONS,
  PERMISSION_DESCRIPTIONS,
  PERMISSIONS,
  ROLE_CODES,
  type PermissionCode,
} from '../src/common/auth/permissions';
import {
  SETTING_DEFINITIONS,
  SETTING_KEYS,
  type SettingKey,
} from '../src/common/settings/setting-definitions';

const prisma = new PrismaClient();

const PASSWORD_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

const ROLE_DEFINITIONS: Record<
  string,
  { name: string; description: string; permissions: PermissionCode[] }
> = {
  [ROLE_CODES.SYSTEM_ADMIN]: {
    name: 'System administrator',
    description: 'Full access to configuration, users, audit and all attendance functions',
    permissions: ALL_PERMISSIONS,
  },
  [ROLE_CODES.ATTENDANCE_ADMIN]: {
    name: 'Attendance administrator',
    description: 'School-wide attendance operations, corrections, policies and reports',
    permissions: [
      PERMISSIONS.PARTICIPANTS_READ,
      PERMISSIONS.CLASSES_READ,
      PERMISSIONS.STATIONS_READ,
      PERMISSIONS.STATIONS_MANAGE,
      PERMISSIONS.STATIONS_OPERATE,
      PERMISSIONS.ATTENDANCE_READ,
      PERMISSIONS.ATTENDANCE_MANUAL,
      PERMISSIONS.ATTENDANCE_CAMERA,
      PERMISSIONS.ATTENDANCE_VERIFY,
      PERMISSIONS.ATTENDANCE_CORRECT,
      PERMISSIONS.POLICIES_READ,
      PERMISSIONS.POLICIES_MANAGE,
      PERMISSIONS.REPORTS_READ,
      PERMISSIONS.REPORTS_EXPORT,
      PERMISSIONS.AUDIT_READ,
      PERMISSIONS.BIOMETRIC_READ,
    ],
  },
  [ROLE_CODES.ATTENDANCE_STAFF]: {
    name: 'Attendance staff',
    description: 'Operate stations and register or verify attendance; no corrections',
    permissions: [
      PERMISSIONS.PARTICIPANTS_READ,
      PERMISSIONS.CLASSES_READ,
      PERMISSIONS.STATIONS_READ,
      PERMISSIONS.STATIONS_OPERATE,
      PERMISSIONS.ATTENDANCE_READ,
      PERMISSIONS.ATTENDANCE_MANUAL,
      PERMISSIONS.ATTENDANCE_CAMERA,
      PERMISSIONS.ATTENDANCE_VERIFY,
    ],
  },
  [ROLE_CODES.TEACHER]: {
    name: 'Teacher',
    description: 'Read access limited to assigned classes and own attendance history',
    permissions: [
      PERMISSIONS.PARTICIPANTS_READ,
      PERMISSIONS.CLASSES_READ,
      PERMISSIONS.ATTENDANCE_READ,
      PERMISSIONS.REPORTS_READ,
    ],
  },
  [ROLE_CODES.PARENT]: {
    name: 'Parent / guardian',
    description: 'Read access limited to linked children',
    permissions: [PERMISSIONS.PARTICIPANTS_READ, PERMISSIONS.ATTENDANCE_READ],
  },
  [ROLE_CODES.BIOMETRIC_ADMIN]: {
    name: 'Biometric administrator',
    description: 'Manage consent records and biometric template lifecycle (gated)',
    permissions: [
      PERMISSIONS.PARTICIPANTS_READ,
      PERMISSIONS.ATTENDANCE_READ,
      PERMISSIONS.BIOMETRIC_READ,
      PERMISSIONS.BIOMETRIC_MANAGE,
      PERMISSIONS.BIOMETRIC_ENROLL,
      PERMISSIONS.BIOMETRIC_DELETE,
      PERMISSIONS.AUDIT_READ,
    ],
  },
};

async function seedPermissions(): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const code of ALL_PERMISSIONS) {
    const permission = await prisma.permission.upsert({
      where: { code },
      create: { code, description: PERMISSION_DESCRIPTIONS[code] },
      update: { description: PERMISSION_DESCRIPTIONS[code] },
    });
    ids.set(code, permission.id);
  }
  return ids;
}

async function seedRoles(permissionIds: Map<string, string>): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const [code, definition] of Object.entries(ROLE_DEFINITIONS)) {
    const role = await prisma.role.upsert({
      where: { code },
      create: { code, name: definition.name, description: definition.description },
      update: { name: definition.name, description: definition.description },
    });
    ids.set(code, role.id);

    for (const permissionCode of definition.permissions) {
      const permissionId = permissionIds.get(permissionCode);
      if (!permissionId) throw new Error(`Missing permission ${permissionCode}`);
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId } },
        create: { roleId: role.id, permissionId },
        update: {},
      });
    }

    // Remove permissions that are no longer part of the role definition.
    await prisma.rolePermission.deleteMany({
      where: {
        roleId: role.id,
        permissionId: { notIn: definition.permissions.map((code) => permissionIds.get(code)!) },
      },
    });
  }
  return ids;
}

function settingValue(key: SettingKey): string | number | boolean {
  const definition = SETTING_DEFINITIONS[key];
  if (key === 'school.timezone') return process.env.SCHOOL_TIMEZONE ?? definition.defaultValue;
  if (key === 'attendance.recognitionThreshold') {
    return Number(process.env.RECOGNITION_THRESHOLD ?? definition.defaultValue);
  }
  if (key === 'attendance.recognitionMargin') {
    return Number(process.env.RECOGNITION_MARGIN ?? definition.defaultValue);
  }
  return definition.defaultValue;
}

// The biometric gate is part of the shipped default and is refreshed on seed so
// existing databases pick up the new default. All other settings keep any value
// an administrator has customised.
const GATE_SETTING_KEYS: SettingKey[] = ['biometric.enabled', 'biometric.approvalReference'];

async function seedSettings(): Promise<void> {
  for (const key of SETTING_KEYS) {
    const definition = SETTING_DEFINITIONS[key];
    await prisma.systemSetting.upsert({
      where: { key },
      create: {
        key,
        value: settingValue(key),
        description: definition.description,
      },
      update: GATE_SETTING_KEYS.includes(key)
        ? { value: settingValue(key), description: definition.description }
        : {},
    });
  }
  await prisma.auditChain.upsert({
    where: { id: 1 },
    create: { id: 1, lastHash: 'GENESIS', count: 0 },
    update: {},
  });
}

async function seedAdmin(roleIds: Map<string, string>): Promise<void> {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) {
    console.warn('SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set; skipping initial administrator');
    return;
  }
  if (password.length < 12) {
    throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters');
  }
  const passwordHash = await hash(password, PASSWORD_OPTIONS);
  const admin = await prisma.user.upsert({
    where: { email },
    create: {
      email,
      passwordHash,
      firstName: 'System',
      lastName: 'Administrator',
      mustChangePassword: true,
    },
    update: {},
  });
  const roleId = roleIds.get(ROLE_CODES.SYSTEM_ADMIN);
  if (!roleId) throw new Error('SYSTEM_ADMIN role missing');
  await prisma.userRole.upsert({
    where: { userId_roleId: { userId: admin.id, roleId } },
    create: { userId: admin.id, roleId },
    update: {},
  });
  console.log(`Initial administrator ready: ${email} (password change required)`);
}

async function seedDemo(roleIds: Map<string, string>): Promise<void> {
  if (process.env.SEED_DEMO_DATA !== 'true') {
    console.log('SEED_DEMO_DATA is not true; skipping demo data');
    return;
  }

  const academicYear = '2026-2027';
  const classData = [
    { code: 'PREK-A', name: 'Pre-Kinder — A', level: 'PRE_KINDER' },
    { code: 'K-A', name: 'Kinder — A', level: 'KINDER' },
    ...Array.from({ length: 10 }, (_, index) => ({
      code: `G${index + 1}-A`,
      name: `Grade ${index + 1} — A`,
      level: index < 6 ? 'PRIMARY' : 'SECONDARY',
    })),
    { code: 'G5-B', name: 'Grade 5 — B', level: 'PRIMARY' },
    { code: 'G11-12-A', name: 'Grade 11–12 — A', level: 'SECONDARY' },
  ];

  const classes = await Promise.all(
    classData.map((data) =>
      prisma.schoolClass.upsert({
        where: { code: data.code },
        create: { ...data, academicYear },
        update: { name: data.name, academicYear, level: data.level },
      }),
    ),
  );
  const classByCode = new Map(classes.map((schoolClass) => [schoolClass.code, schoolClass]));
  const classId = (code: string): string => {
    const schoolClass = classByCode.get(code);
    if (!schoolClass) throw new Error(`Seed class ${code} was not created`);
    return schoolClass.id;
  };

  // Replace the former standalone grades 11 and 12 with the combined course.
  // Move any existing assignments first so re-seeding never orphans participants.
  const legacyGrades = await prisma.schoolClass.findMany({
    where: { code: { in: ['G11-A', 'G12-A'] } },
    select: { id: true },
  });
  if (legacyGrades.length > 0) {
    const legacyIds = legacyGrades.map((schoolClass) => schoolClass.id);
    const combinedId = classId('G11-12-A');
    await prisma.studentProfile.updateMany({
      where: { classId: { in: legacyIds } },
      data: { classId: combinedId },
    });
    const assignments = await prisma.teacherAssignment.findMany({
      where: { classId: { in: legacyIds } },
      select: { participantId: true },
    });
    for (const assignment of assignments) {
      await prisma.teacherAssignment.upsert({
        where: {
          participantId_classId: {
            participantId: assignment.participantId,
            classId: combinedId,
          },
        },
        create: { participantId: assignment.participantId, classId: combinedId },
        update: {},
      });
    }
    await prisma.teacherAssignment.deleteMany({ where: { classId: { in: legacyIds } } });
    await prisma.schoolClass.deleteMany({ where: { id: { in: legacyIds } } });
  }

  const registrationDate = new Date('2026-09-01T00:00:00.000Z');
  const students = [
    {
      schoolId: 'JLS-2026-0001',
      firstName: 'Amina',
      lastName: 'Diallo',
      classId: classId('G1-A'),
    },
    { schoolId: 'JLS-2026-0002', firstName: 'Kwame', lastName: 'Mensah', classId: classId('G1-A') },
    { schoolId: 'JLS-2026-0003', firstName: 'Sara', lastName: 'Okafor', classId: classId('G1-A') },
    { schoolId: 'JLS-2026-0004', firstName: 'Daniel', lastName: 'Mwangi', classId: classId('G2-A') },
  ];

  for (const student of students) {
    const participant = await prisma.participant.upsert({
      where: { schoolId: student.schoolId },
      create: {
        schoolId: student.schoolId,
        type: 'STUDENT',
        firstName: student.firstName,
        lastName: student.lastName,
        registrationDate,
      },
      update: { firstName: student.firstName, lastName: student.lastName },
    });
    await prisma.studentProfile.upsert({
      where: { participantId: participant.id },
      create: { participantId: participant.id, classId: student.classId, admissionDate: registrationDate },
      update: { classId: student.classId },
    });
  }

  const teachers = [
    { schoolId: 'JLS-T-0001', firstName: 'Grace', lastName: 'Njoroge', classId: classId('G1-A') },
    { schoolId: 'JLS-T-0002', firstName: 'Samuel', lastName: 'Adeyemi', classId: classId('G2-A') },
  ];
  for (const teacher of teachers) {
    const participant = await prisma.participant.upsert({
      where: { schoolId: teacher.schoolId },
      create: {
        schoolId: teacher.schoolId,
        type: 'TEACHER',
        firstName: teacher.firstName,
        lastName: teacher.lastName,
        registrationDate,
      },
      update: { firstName: teacher.firstName, lastName: teacher.lastName },
    });
    await prisma.teacherProfile.upsert({
      where: { participantId: participant.id },
      create: { participantId: participant.id, hiredAt: registrationDate },
      update: {},
    });
    await prisma.teacherAssignment.upsert({
      where: {
        participantId_classId: { participantId: participant.id, classId: teacher.classId },
      },
      create: { participantId: participant.id, classId: teacher.classId },
      update: {},
    });
  }

  await Promise.all(
    [
      { code: 'MAIN-GATE', name: 'Main gate', location: 'Main entrance' },
      { code: 'JUNIOR-GATE', name: 'Junior school gate', location: 'Junior block' },
    ].map((station) =>
      prisma.attendanceStation.upsert({
        where: { code: station.code },
        create: station,
        update: { name: station.name, location: station.location },
      }),
    ),
  );

  const policies: Prisma.AttendancePolicyUncheckedCreateInput[] = [
    {
      code: 'STUDENT-DEFAULT',
      name: 'Student default policy',
      participantType: 'STUDENT',
      requireEntry: true,
      requireExit: true,
      allowMultipleEntries: false,
      allowExitWithoutEntry: false,
      requireReasonForManual: true,
      lateAfterLocal: '08:15',
      earlyExitBeforeLocal: '14:30',
    },
    {
      code: 'TEACHER-DEFAULT',
      name: 'Teacher default policy',
      participantType: 'TEACHER',
      requireEntry: true,
      requireExit: true,
      allowMultipleEntries: false,
      allowExitWithoutEntry: false,
      requireReasonForManual: true,
      lateAfterLocal: '08:00',
      earlyExitBeforeLocal: '15:00',
    },
  ];
  for (const policy of policies) {
    await prisma.attendancePolicy.upsert({
      where: { code: policy.code },
      create: policy,
      update: { name: policy.name },
    });
  }

  const parentEmail = process.env.SEED_PARENT_EMAIL?.trim().toLowerCase() ?? 'parent@jola.school';
  const parentPassword = process.env.SEED_PARENT_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD;
  if (parentPassword && parentPassword.length >= 12) {
    const passwordHash = await hash(parentPassword, PASSWORD_OPTIONS);
    const parent = await prisma.user.upsert({
      where: { email: parentEmail },
      create: {
        email: parentEmail,
        passwordHash,
        firstName: 'Demo',
        lastName: 'Parent',
        mustChangePassword: true,
      },
      update: {},
    });
    const parentRoleId = roleIds.get(ROLE_CODES.PARENT);
    if (parentRoleId) {
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: parent.id, roleId: parentRoleId } },
        create: { userId: parent.id, roleId: parentRoleId },
        update: {},
      });
    }
    const child = await prisma.participant.findUnique({ where: { schoolId: 'JLS-2026-0001' } });
    if (child) {
      await prisma.guardianLink.upsert({
        where: {
          parentUserId_participantId: { parentUserId: parent.id, participantId: child.id },
        },
        create: {
          parentUserId: parent.id,
          participantId: child.id,
          relationship: 'PARENT',
          isPrimary: true,
          canReceiveNotifications: true,
        },
        update: {},
      });
    }
    console.log(`Demo parent ready: ${parentEmail}`);
  }

  // Demo biometric authorization records are deliberately NOT created. Enrolment
  // stays disabled until the school records approval, DPIA and consent evidence.
  console.log('Demo classes, participants, stations and policies ready');
}

async function main(): Promise<void> {
  const permissionIds = await seedPermissions();
  const roleIds = await seedRoles(permissionIds);
  await seedSettings();
  await seedAdmin(roleIds);
  await seedDemo(roleIds);
  console.log(
    'Seed completed. Biometric processing is enabled by default with a placeholder approval reference; replace it with the school reference.',
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
