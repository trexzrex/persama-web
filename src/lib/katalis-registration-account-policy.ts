import { Forbidden, type Access, type CollectionConfig } from 'payload';

import { applicationEnabled } from './katalis-local';

const self: Access = ({ id, req: { user } }) => {
  if (user?.collection !== 'users') return false;
  if (id !== undefined) return String(id) === String(user.id);
  return { id: { equals: user.id } };
};

export function registrationAccountPolicy(env = process.env): Pick<CollectionConfig, 'access' | 'hooks'> | undefined {
  const fixture = applicationEnabled(env);
  // Hosted admin accounts can share the identity store even when KATALIS is off.
  if (!fixture && env.NODE_ENV !== 'production') return;

  return {
    access: {
      ...(fixture ? { create: () => false } : {}),
      update: fixture ? () => false : self,
      delete: () => false,
    },
    hooks: {
      beforeOperation: [({ operation }) => {
        if (operation === 'forgotPassword' || operation === 'resetPassword' || operation === 'unlock') throw new Forbidden();
      }],
    },
  };
}
