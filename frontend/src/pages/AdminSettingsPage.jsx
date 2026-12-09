import { useEffect, useState } from 'react';
import { Plus, Shield, Users } from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Badge,
  Button,
  Checkbox,
  Heading,
  Icon,
  Surface,
  Text,
  TextInput,
} from '../components/atoms';
import { FormField, Pagination, SearchableSelect } from '../components/molecules';
import { DataTable } from '../components/organisms';
import { usePaginatedQuery } from '../hooks/usePaginatedQuery';
import { usePersistedState } from '../hooks/usePersistedState';
import { STORAGE_TYPE_LABELS } from '../utils/format';

export function AdminSettingsPage() {
  const [subTab, setSubTab] = usePersistedState('settings_subtab', 'users');
  const [permissions, setPermissions] = useState([]);
  const [rolesList, setRolesList] = useState([]);
  const [sites, setSites] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [storages, setStorages] = useState([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadRefs = () => {
    Promise.all([
      apiRequest('/permissions'),
      apiRequest('/roles', { params: { page_size: 100 } }),
      apiRequest('/masters/sites', { params: { page_size: 100 } }),
      apiRequest('/masters/departments', { params: { page_size: 100 } }),
      apiRequest('/masters/storages', { params: { page_size: 100 } }),
    ])
      .then(([p, r, s, d, st]) => {
        setPermissions(p || []);
        setRolesList(r.items || []);
        setSites(s.items || []);
        setDepartments(d.items || []);
        setStorages(st.items || []);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadRefs();
  }, []);

  const usersQ = usePaginatedQuery('/users', { pageSize: 10, enabled: subTab === 'users' });
  const rolesQ = usePaginatedQuery('/roles', { pageSize: 10, enabled: subTab === 'roles' });

  // New User Form
  const [userForm, setUserForm] = useState({
    employee_code: '',
    full_name: '',
    email: '',
    phone: '',
    password: 'password123',
    site_id: '',
    department_id: '',
    assigned_storage_id: '',
    role_id: '',
  });
  const [savingUser, setSavingUser] = useState(false);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSavingUser(true);
    try {
      await apiRequest('/users', {
        method: 'POST',
        body: {
          employee_code: userForm.employee_code,
          full_name: userForm.full_name,
          email: userForm.email,
          phone: userForm.phone || null,
          password: userForm.password,
          site_id: userForm.site_id || null,
          department_id: userForm.department_id || null,
          assigned_storage_id: userForm.assigned_storage_id || null,
          role_ids: userForm.role_id ? [userForm.role_id] : [],
        },
      });
      setUserForm({
        employee_code: '',
        full_name: '',
        email: '',
        phone: '',
        password: 'password123',
        site_id: userForm.site_id,
        department_id: userForm.department_id,
        assigned_storage_id: '',
        role_id: userForm.role_id,
      });
      setNotice('User / Operator added successfully.');
      usersQ.refetch();
    } catch (err) {
      setError(err.message || 'Failed to add user');
    } finally {
      setSavingUser(false);
    }
  };

  // New Role & Permission Matrix
  const [roleForm, setRoleForm] = useState({ code: '', name: '', description: '' });
  const [selectedRole, setSelectedRole] = useState(null);
  const [rolePermIds, setRolePermIds] = useState(new Set());
  const [savingRole, setSavingRole] = useState(false);

  const handleCreateRole = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSavingRole(true);
    try {
      await apiRequest('/roles', {
        method: 'POST',
        body: { ...roleForm, permission_ids: [] },
      });
      setRoleForm({ code: '', name: '', description: '' });
      setNotice('New role created successfully.');
      rolesQ.refetch();
      loadRefs();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingRole(false);
    }
  };

  const openRolePerms = (role) => {
    setSelectedRole(role);
    setRolePermIds(new Set((role.permissions || []).map((p) => p.id)));
    setNotice('');
    setError('');
  };

  const togglePerm = (pid) => {
    setRolePermIds((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  };

  const saveRolePerms = async () => {
    if (!selectedRole) return;
    setError('');
    setNotice('');
    try {
      await apiRequest(`/roles/${selectedRole.id}/permissions`, {
        method: 'PUT',
        body: { permission_ids: Array.from(rolePermIds) },
      });
      setNotice(`Permissions updated for role ${selectedRole.name}.`);
      rolesQ.refetch();
      loadRefs();
    } catch (err) {
      setError(err.message);
    }
  };

  const siteOpts = sites.map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` }));
  const deptOpts = departments.map((d) => ({ value: d.id, label: d.name }));
  const storageOpts = storages.map((s) => ({
    value: s.id,
    label: `${s.code} — ${s.name}`,
    description: STORAGE_TYPE_LABELS[s.storage_type],
  }));
  const roleOpts = rolesList.map((r) => ({ value: r.id, label: `${r.name} (${r.code})` }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        <Button
          variant={subTab === 'users' ? 'primary' : 'white'}
          onClick={() => setSubTab('users')}
          leftIcon={<Icon as={Users} size="sm" />}
        >
          Users &amp; Lube Operators
        </Button>
        <Button
          variant={subTab === 'roles' ? 'primary' : 'white'}
          onClick={() => setSubTab('roles')}
          leftIcon={<Icon as={Shield} size="sm" />}
        >
          Roles &amp; Permission Matrix
        </Button>
      </div>

      {notice && <div className="bg-sky-tint text-brand px-4 py-2.5 text-[12px] font-bold">{notice}</div>}
      {error && <div className="bg-danger-soft text-danger px-4 py-2.5 text-[12px] font-bold">{error}</div>}

      {/* USERS & OPERATOR LUBE */}
      {subTab === 'users' && (
        <>
          <Surface elevation="sm" className="p-5 flex flex-col gap-4 relative z-20">
            <Heading as="h2" size="lg">
              Add New User / Lube Operator
            </Heading>
            <form onSubmit={handleCreateUser} className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-3 items-end">
              <FormField label="Employee ID" required>
                <TextInput
                  value={userForm.employee_code}
                  onChange={(e) => setUserForm((p) => ({ ...p, employee_code: e.target.value }))}
                  placeholder="OP-LUBE-03"
                  required
                />
              </FormField>
              <FormField label="Full Name" required>
                <TextInput
                  value={userForm.full_name}
                  onChange={(e) => setUserForm((p) => ({ ...p, full_name: e.target.value }))}
                  placeholder="Operator or staff name"
                  required
                />
              </FormField>
              <FormField label="Work Email" required>
                <TextInput
                  type="email"
                  value={userForm.email}
                  onChange={(e) => setUserForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="operator@mining.co.id"
                  required
                />
              </FormField>
              <FormField label="Initial Password" required>
                <TextInput
                  type="password"
                  value={userForm.password}
                  onChange={(e) => setUserForm((p) => ({ ...p, password: e.target.value }))}
                  required
                />
              </FormField>
              <FormField label="Access Role" required>
                <SearchableSelect
                  options={roleOpts}
                  value={userForm.role_id}
                  onChange={(v) => setUserForm((p) => ({ ...p, role_id: v }))}
                  placeholder="Select Role (Lube Operator, Warehouse...)"
                />
              </FormField>
              <FormField label="Default Storage / Lube Truck">
                <SearchableSelect
                  options={storageOpts}
                  value={userForm.assigned_storage_id}
                  onChange={(v) => setUserForm((p) => ({ ...p, assigned_storage_id: v }))}
                  placeholder="Optional (LT-01 / LB-WS01)"
                />
              </FormField>
              <FormField label="Mining Site">
                <SearchableSelect
                  options={siteOpts}
                  value={userForm.site_id}
                  onChange={(v) => setUserForm((p) => ({ ...p, site_id: v }))}
                  placeholder="Select Site"
                />
              </FormField>
              <FormField label="Department">
                <SearchableSelect
                  options={deptOpts}
                  value={userForm.department_id}
                  onChange={(v) => setUserForm((p) => ({ ...p, department_id: v }))}
                  placeholder="Select Department"
                />
              </FormField>
              <div className="md:col-span-3 lg:col-span-4 flex justify-end">
                <Button type="submit" variant="primary" disabled={savingUser} leftIcon={<Icon as={Plus} size="sm" />}>
                  {savingUser ? 'Saving...' : 'Add User / Operator'}
                </Button>
              </div>
            </form>
          </Surface>

          <DataTable
            title={`Users & Lube Operators (${usersQ.total})`}
            loading={usersQ.loading}
            data={usersQ.items}
            columns={[
              {
                key: 'employee_code',
                label: 'Employee ID / Name',
                render: (_, r) => (
                  <div>
                    <div className="font-bold text-ink">{r.full_name}</div>
                    <div className="text-[12px] text-ink-muted">
                      {r.employee_code} &bull; {r.email}
                    </div>
                  </div>
                ),
              },
              {
                key: 'roles',
                label: 'Roles',
                render: (roles) => (
                  <div className="flex flex-wrap gap-1">
                    {(roles || []).map((rl) => (
                      <Badge key={rl.id} variant="blue">
                        {rl.name}
                      </Badge>
                    ))}
                  </div>
                ),
              },
              {
                key: 'assigned_storage_name',
                label: 'Default Storage / Lube Truck',
                render: (v) => (v ? <Badge variant="sky">{v}</Badge> : <span className="text-ink-muted">-</span>),
              },
              { key: 'site_name', label: 'Site', render: (v) => v || '-' },
              {
                key: 'is_active',
                label: 'Status',
                render: (v) => <Badge variant={v ? 'blue' : 'muted'}>{v ? 'Active' : 'Inactive'}</Badge>,
              },
            ]}
            footer={
              <Pagination
                page={usersQ.page}
                totalPages={usersQ.totalPages}
                total={usersQ.total}
                pageSize={usersQ.pageSize}
                onPageChange={usersQ.setPage}
              />
            }
          />
        </>
      )}

      {/* ROLES & PERMISSION MATRIX */}
      {subTab === 'roles' && (
        <>
          <Surface elevation="sm" className="p-5 flex flex-col gap-4">
            <Heading as="h2" size="lg">
              Create Dynamic Role
            </Heading>
            <form onSubmit={handleCreateRole} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <FormField label="Role Code" required>
                <TextInput
                  value={roleForm.code}
                  onChange={(e) => setRoleForm((p) => ({ ...p, code: e.target.value }))}
                  placeholder="LUBE_LEAD"
                  required
                />
              </FormField>
              <FormField label="Role Name" required>
                <TextInput
                  value={roleForm.name}
                  onChange={(e) => setRoleForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Lube & Service Foreman"
                  required
                />
              </FormField>
              <FormField label="Description">
                <TextInput
                  value={roleForm.description}
                  onChange={(e) => setRoleForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Role responsibilities..."
                />
              </FormField>
              <Button type="submit" variant="primary" disabled={savingRole} leftIcon={<Icon as={Plus} size="sm" />}>
                Create Role
              </Button>
            </form>
          </Surface>

          <DataTable
            title={`Roles (${rolesQ.total})`}
            loading={rolesQ.loading}
            data={rolesQ.items}
            columns={[
              { key: 'code', label: 'Code', render: (v) => <span className="font-bold text-brand">{v}</span> },
              { key: 'name', label: 'Role Name' },
              { key: 'description', label: 'Description', render: (v) => v || '-' },
              {
                key: 'permissions',
                label: 'Permissions',
                render: (perms) => <Badge variant="sky">{(perms || []).length} permissions</Badge>,
              },
              {
                key: 'actions',
                label: 'Actions',
                render: (_, r) => (
                  <Button variant="white" size="sm" onClick={() => openRolePerms(r)}>
                    Manage Permissions
                  </Button>
                ),
              },
            ]}
            footer={
              <Pagination
                page={rolesQ.page}
                totalPages={rolesQ.totalPages}
                total={rolesQ.total}
                pageSize={rolesQ.pageSize}
                onPageChange={rolesQ.setPage}
              />
            }
          />

          {selectedRole && (
            <Surface elevation="md" className="p-5 sm:p-6 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Heading as="h2" size="lg">
                    Permission Matrix — {selectedRole.name} ({selectedRole.code})
                  </Heading>
                  <Text size="sm" tone="muted">
                    Select operational permissions for this role (zero hardcoded roles).
                  </Text>
                </div>
                <div className="flex gap-2">
                  <Button variant="white" onClick={() => setSelectedRole(null)}>
                    Close
                  </Button>
                  <Button variant="primary" onClick={saveRolePerms}>
                    Save Permissions
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {permissions.map((perm) => (
                  <label
                    key={perm.id}
                    className="bg-canvas p-3 flex items-start gap-2.5 cursor-pointer hover:bg-sky-tint"
                  >
                    <Checkbox
                      checked={rolePermIds.has(perm.id)}
                      onChange={() => togglePerm(perm.id)}
                    />
                    <div>
                      <div className="text-[12px] font-bold text-ink">{perm.code}</div>
                      <div className="text-[12px] text-ink-muted">{perm.description}</div>
                    </div>
                  </label>
                ))}
              </div>
            </Surface>
          )}
        </>
      )}
    </div>
  );
}
