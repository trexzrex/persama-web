import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  return next(specifier === '../lib/katalis-student-access' ? `${specifier}.ts` : specifier, context);
} });

const { Users } = await import('../src/collections/Users.ts');

function withOfficers(t) {
  const before = process.env.KATALIS_STUDENT_OFFICER_IDS;
  process.env.KATALIS_STUDENT_OFFICER_IDS = '3,5';
  t.after(() => {
    if (before === undefined) delete process.env.KATALIS_STUDENT_OFFICER_IDS;
    else process.env.KATALIS_STUDENT_OFFICER_IDS = before;
  });
}

function request(id) {
  return { req: { user: id == null ? null : { id, collection: 'users' } } };
}

test('admin account edits exclude other officers, also for bulk updates', t => {
  withOfficers(t);
  assert.equal(Users.access?.update?.({ ...request(4), id: '3' }), false);
  assert.equal(Users.access.update({ ...request(3), id: '3' }), true);
  assert.equal(Users.access.update({ ...request(4), id: '6' }), true);
  assert.equal(Users.access.update(request(null)), false);
  assert.deepEqual(Users.access.update(request(4)), { id: { not_in: [3, 5] } });
  assert.deepEqual(Users.access.update(request(3)), { id: { not_in: [5] } });
});

test('ordinary admin records remain removable; officer records do not', t => {
  withOfficers(t);
  assert.equal(Users.access?.delete?.({ ...request(3), id: '3' }), false);
  assert.equal(Users.access.delete({ ...request(4), id: '6' }), true);
  assert.deepEqual(Users.access.delete(request(4)), { id: { not_in: [3, 5] } });
});

test('designated officers use operator-assisted account recovery', t => {
  withOfficers(t);
  for (const operation of ['forgotPassword', 'resetPassword']) {
    assert.throws(() => {
      for (const hook of Users.hooks?.beforeOperation ?? []) hook({ operation });
    }, { status: 403 });
  }
  for (const hook of Users.hooks?.beforeOperation ?? []) {
    assert.doesNotThrow(() => hook({ operation: 'login' }));
  }
});
