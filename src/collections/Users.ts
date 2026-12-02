import { APIError, type Access, type CollectionConfig } from "payload";

import { studentOfficerIds } from "../lib/katalis-student-access";

function protectOfficers(allowOwnEdit: boolean): Access {
  return ({ id, req: { user } }) => {
    if (!user) return false;
    const protectedIds = studentOfficerIds().filter(officerId => !allowOwnEdit || officerId !== Number(user.id));
    if (id !== undefined) return !protectedIds.includes(Number(id));
    // Payload applies this filter to every target in a bulk operation.
    return protectedIds.length ? { id: { not_in: protectedIds } } : true;
  };
}

export const Users: CollectionConfig = {
  slug: "users",
  labels: {
    singular: "Admin",
    plural: "Admin",
  },
  admin: {
    useAsTitle: "email",
    defaultColumns: ["email", "nama", "kelompok"],
    group: "Pengaturan",
  },
  auth: true,
  access: {
    update: protectOfficers(true),
    delete: protectOfficers(false),
    unlock: protectOfficers(false),
  },
  hooks: {
    beforeOperation: [({ operation }) => {
      // The school runs recovery through its operator, without Payload reset email.
      if ((operation === 'forgotPassword' || operation === 'resetPassword') && studentOfficerIds().length) {
        throw new APIError('Hubungi pengelola Webpersama untuk pemulihan akun admin.', 403);
      }
    }],
  },
  fields: [
    {
      name: "nama",
      type: "text",
      label: "Nama",
      required: true,
    },
    {
      name: "kelompok",
      type: "select",
      label: "Kelompok",
      required: true,
      defaultValue: "inti",
      options: [
        { label: "Inti", value: "inti" },
        { label: "Humas", value: "humas" },
        { label: "Diklat", value: "diklat" },
        { label: "Senorga", value: "senorga" },
      ],
    },
  ],
};
