import { Forbidden, type CollectionConfig } from "payload";
import { applicationEnabled } from "../lib/katalis-local";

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
  // Local fixture only: stock Users lets any admin change other admin accounts.
  // Keep account maintenance in the seed so admins cannot assume reviewer identity.
  ...(applicationEnabled() ? {
    access: { create: () => false, update: () => false, delete: () => false },
    hooks: {
      beforeOperation: [({ operation }) => {
        if (operation === "forgotPassword" || operation === "resetPassword" || operation === "unlock") throw new Forbidden();
      }],
    },
  } satisfies Partial<CollectionConfig> : {}),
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
