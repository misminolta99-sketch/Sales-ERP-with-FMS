// =============================================================================
// Settings → Users (Admin only)
//   Add staff and customer logins, change role / name / customer parties,
//   reset passwords, deactivate. New passwords are shown ONCE — copy them.
//   The server also stops you from deactivating yourself or removing the last Admin.
// =============================================================================
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Pencil, Plus, UserCheck, UserX, X } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../auth/useAuth';
import { fmtDate } from '../lib/format';
import { ROLE_LABEL } from '../lib/permissions';
import { useTxOptions } from '../lib/salesHooks';
import { Badge, Button, ErrorBox, PageHeader } from '../components/ui';
import Modal, { Field } from '../components/Modal';
import { useToast } from '../components/Toast';

const ROLE_HELP = {
  ADMIN: 'Everything, including users, delete and the MD complaint decision',
  SALES: 'Add / edit transactions and enquiries, mark FMS steps Done, Won / Lost',
  VIEWER: 'Can see all staff pages, cannot change anything',
  CUSTOMER: 'Only the customer portal: their own orders and complaints',
};
const ROLE_TONE = { ADMIN: 'late', SALES: 'blue', VIEWER: 'grey', CUSTOMER: 'ok' };

export default function Users() {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['users'], queryFn: () => api.get('/users') });
  const [editing, setEditing] = useState(null); // null | {} (new) | user
  const [shown, setShown] = useState(null); // { username, password } after create / reset

  const refresh = () => qc.invalidateQueries({ queryKey: ['users'] });
  const create = useMutation({ mutationFn: (b) => api.post('/users', b), onSuccess: refresh });
  const update = useMutation({
    mutationFn: ({ id, ...b }) => api.patch(`/users/${id}`, b),
    onSuccess: refresh,
  });
  const reset = useMutation({
    mutationFn: (id) => api.post(`/users/${id}/reset-password`, {}),
    onSuccess: refresh,
  });

  const toggleActive = (u) =>
    update
      .mutateAsync({ id: u.id, active: !u.active })
      .then(() =>
        toast.success(
          u.active
            ? `${u.username} deactivated — they can no longer log in`
            : `${u.username} activated`
        )
      )
      .catch((e) => toast.error(e.message));

  const resetPw = (u) => {
    if (
      !window.confirm(
        `Make a new password for ${u.username}? Their old password will stop working.`
      )
    )
      return;
    reset
      .mutateAsync(u.id)
      .then((r) => setShown({ username: u.username, password: r.password, reset: true }))
      .catch((e) => toast.error(e.message));
  };

  const users = q.data?.users ?? [];

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Who can log in, and what they can do."
        actions={
          <Button variant="accent" onClick={() => setEditing({})}>
            <Plus className="h-4 w-4" /> Add user
          </Button>
        }
      />
      {q.error && <ErrorBox>{q.error.message}</ErrorBox>}

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Customer parties</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Added</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {q.isLoading && (
                <tr>
                  <td colSpan={6} className="px-4 py-6">
                    <div className="h-4 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  </td>
                </tr>
              )}
              {users.map((u) => {
                const self = u.id === me.id;
                return (
                  <tr key={u.id} className={`align-top ${u.active ? '' : 'opacity-60'}`}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {u.name}{' '}
                        {self && <span className="text-xs font-normal text-slate-500">(you)</span>}
                      </div>
                      <div className="text-xs text-slate-500">{u.username}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={ROLE_TONE[u.role]}>{ROLE_LABEL[u.role]}</Badge>
                    </td>
                    <td className="max-w-[260px] px-4 py-3 text-slate-600 dark:text-slate-300">
                      {u.role === 'CUSTOMER' ? (
                        u.parties.join(', ')
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {u.active ? (
                        <Badge tone="ok">Active</Badge>
                      ) : (
                        <Badge tone="grey">Deactivated</Badge>
                      )}
                      {u.locked && (
                        <div className="mt-1">
                          <Badge tone="soon">Locked (wrong passwords)</Badge>
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                      {fmtDate(u.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right">
                      <IconBtn label={`Edit ${u.username}`} onClick={() => setEditing(u)}>
                        <Pencil className="h-4 w-4" />
                      </IconBtn>
                      <IconBtn
                        label={`Reset password for ${u.username}`}
                        onClick={() => resetPw(u)}
                      >
                        <KeyRound className="h-4 w-4" />
                      </IconBtn>
                      {!self && (
                        <IconBtn
                          label={u.active ? `Deactivate ${u.username}` : `Activate ${u.username}`}
                          onClick={() => toggleActive(u)}
                          danger={u.active}
                        >
                          {u.active ? (
                            <UserX className="h-4 w-4" />
                          ) : (
                            <UserCheck className="h-4 w-4" />
                          )}
                        </IconBtn>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <p className="mt-3 text-xs text-slate-500">
        Deactivated users cannot log in, but their history (who clicked Done, etc.) is kept.
        Passwords are stored scrambled — nobody can look them up, only reset them.
      </p>

      {editing && (
        <UserModal
          user={editing.id ? editing : null}
          isSelf={editing.id === me.id}
          mutation={editing.id ? update : create}
          onClose={() => setEditing(null)}
          onCreated={(r) => setShown({ username: r.user.username, password: r.password })}
          onSaved={(u) => toast.success(`Saved ${u.username}`)}
        />
      )}
      {shown && <PasswordModal {...shown} onClose={() => setShown(null)} />}
    </>
  );
}

function IconBtn({ label, onClick, danger, children }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`rounded-lg p-1.5 text-slate-500 ${danger ? 'hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40' : 'hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800'}`}
    >
      {children}
    </button>
  );
}

function UserModal({ user, isSelf, mutation, onClose, onCreated, onSaved }) {
  const editing = !!user;
  const opts = useTxOptions(); // known party names for suggestions
  const [f, setF] = useState({
    name: user?.name ?? '',
    username: user?.username ?? '',
    role: user?.role ?? 'SALES',
    parties: user?.parties ?? [],
    pwMode: 'auto',
    password: '',
  });
  const [partyInput, setPartyInput] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const addParty = () => {
    const p = partyInput.trim().replace(/\s+/g, ' ');
    if (p && !f.parties.some((x) => x.toLowerCase() === p.toLowerCase()))
      setF((x) => ({ ...x, parties: [...x.parties, p] }));
    setPartyInput('');
  };

  const submit = () => {
    const parties =
      f.role === 'CUSTOMER'
        ? partyInput.trim()
          ? [...f.parties, partyInput.trim()]
          : f.parties
        : [];
    if (editing) {
      mutation.mutate(
        { id: user.id, name: f.name, role: f.role, parties },
        { onSuccess: (r) => (onSaved(r.user), onClose()) }
      );
    } else {
      mutation.mutate(
        {
          username: f.username,
          name: f.name,
          role: f.role,
          parties,
          password: f.pwMode === 'set' ? f.password : undefined,
        },
        { onSuccess: (r) => (onClose(), onCreated(r)) }
      );
    }
  };

  return (
    <Modal
      open
      title={editing ? `Edit ${user.username}` : 'Add user'}
      submitLabel={editing ? 'Save' : 'Add user'}
      busy={mutation.isPending}
      error={mutation.error?.message}
      onClose={() => {
        mutation.reset();
        onClose();
      }}
      onSubmit={submit}
    >
      <Field label="Full name" required>
        <input
          className="input"
          required
          maxLength={80}
          value={f.name}
          onChange={set('name')}
          placeholder="e.g. Ramesh Sir"
        />
      </Field>
      {!editing && (
        <Field label="Username (for logging in)" required>
          <input
            className="input lowercase"
            required
            minLength={3}
            maxLength={30}
            pattern="[A-Za-z0-9._\-]{3,30}"
            title="3–30 characters: letters, numbers, dot, dash or underscore"
            value={f.username}
            onChange={set('username')}
            autoComplete="off"
            autoCapitalize="none"
            placeholder="e.g. ramesh"
          />
        </Field>
      )}
      <Field label="Role" required>
        <select className="input" value={f.role} onChange={set('role')} disabled={isSelf}>
          {Object.keys(ROLE_HELP).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-xs text-slate-500">
          {isSelf ? 'You cannot change your own role.' : ROLE_HELP[f.role]}
        </span>
      </Field>

      {f.role === 'CUSTOMER' && (
        <Field label="Customer's company name(s)" required>
          <div className="flex gap-2">
            <input
              className="input"
              list="user-parties"
              value={partyInput}
              onChange={(e) => setPartyInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addParty();
                }
              }}
              placeholder="Type or pick, then Add"
              autoComplete="off"
            />
            <Button type="button" variant="secondary" onClick={addParty}>
              Add
            </Button>
          </div>
          <datalist id="user-parties">
            {opts.data?.parties.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {f.parties.map((p) => (
              <span
                key={p}
                className="inline-flex items-center gap-1 rounded-full bg-green-100 py-0.5 pl-2.5 pr-1 text-xs font-medium text-green-800 dark:bg-green-900/40 dark:text-green-200"
              >
                {p}
                <button
                  type="button"
                  onClick={() => setF((x) => ({ ...x, parties: x.parties.filter((y) => y !== p) }))}
                  className="rounded-full p-0.5 hover:bg-green-200 dark:hover:bg-green-800"
                  aria-label={`Remove ${p}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <span className="mt-1 block text-xs text-slate-500">
            They will see orders and complaints for these names only. Spelling must match your
            records (capitals and extra spaces don&apos;t matter).
          </span>
        </Field>
      )}

      {!editing && (
        <fieldset>
          <legend className="label">Password</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="pwMode"
              checked={f.pwMode === 'auto'}
              onChange={() => setF((x) => ({ ...x, pwMode: 'auto' }))}
            />
            Make a strong password for me
          </label>
          <label className="mt-1 flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="pwMode"
              checked={f.pwMode === 'set'}
              onChange={() => setF((x) => ({ ...x, pwMode: 'set' }))}
            />
            I will type one
          </label>
          {f.pwMode === 'set' && (
            <input
              className="input mt-2"
              type="text"
              minLength={8}
              required
              value={f.password}
              onChange={set('password')}
              placeholder="At least 8 characters"
              autoComplete="new-password"
            />
          )}
        </fieldset>
      )}
    </Modal>
  );
}

function PasswordModal({ username, password, reset, onClose }) {
  const toast = useToast();
  const text = `Minolta Chem ERP login\nUsername: ${username}\nPassword: ${password}`;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New password"
        className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-900"
      >
        <h3 className="font-semibold text-slate-900 dark:text-white">
          {reset ? 'New password' : 'User added'}
        </h3>
        <p className="mt-1 text-sm text-slate-500">
          Copy this now — it is shown only once. Send it to the person privately.
        </p>
        <div className="mt-4 space-y-1 rounded-lg bg-slate-100 p-3 font-mono text-sm dark:bg-slate-800">
          <div>
            Username: <b>{username}</b>
          </div>
          <div>
            Password: <b data-testid="new-password">{password}</b>
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button
            variant="secondary"
            onClick={() =>
              navigator.clipboard
                .writeText(text)
                .then(() => toast.success('Copied'))
                .catch(() => toast.error('Could not copy — please select and copy it'))
            }
          >
            <Copy className="h-4 w-4" /> Copy
          </Button>
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </div>
  );
}
