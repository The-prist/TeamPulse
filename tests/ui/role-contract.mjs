// Expectations are independent of the session under test. Based on migrations V4 and V5.
import assert from 'node:assert/strict'

const views = 'attendance:view team:view worklog:view'
const collaboration = views + ' kanban:view schedule:view'
const management = collaboration + ' user:view comment:view device:view'
const personal = collaboration + ' makeup:submit'
const approval = ' attendance:approve makeup:submit'
const all = management + approval + ' attendance:manage attendance:rule audit:view comment:manage dashboard:company device:manage kanban:manage schedule:manage sensitive:manage team:manage user:manage worklog:manage'

const grants = {
  employee: personal,
  leader: personal + ' comment:view schedule:manage',
  manager: management + approval + ' comment:manage kanban:manage schedule:manage team:manage',
  auditor: management + ' audit:view dashboard:company',
  hr: views + approval + ' attendance:manage attendance:rule audit:view comment:view dashboard:company device:view user:view',
  sysadmin: all,
}
export const roles = Object.keys(grants)
export const permissions = all.split(' ').sort()
assert.equal(new Set(permissions).size, 22)
export function verifySession(role, login) {
  const scope = role==='employee' ? 'SELF' : ['manager','leader'].includes(role) ? 'DEPT' : 'ALL'
  assert.equal(login.role,role)
  assert.equal(login.dataScope,scope)
  const expected = grants[role].split(' ').sort()
  assert.deepEqual([...login.permissions].sort(),expected,role+' permission set')
  assert.equal(expected.every(key=>permissions.includes(key)),true)
  return key => !key || expected.includes(key)
}
