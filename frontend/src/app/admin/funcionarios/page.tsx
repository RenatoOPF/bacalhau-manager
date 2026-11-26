'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Employee, type Role } from '@/lib/api';
import { useAdminUser } from '../user-context';

const ROLES: { value: Role; label: string }[] = [
  { value: 'ADMIN', label: 'Administrador' },
  { value: 'MANAGER', label: 'Gerente' },
  { value: 'KITCHEN', label: 'Cozinha' },
  { value: 'DELIVERY', label: 'Entregador' },
];

const roleLabel = (r: Role) => ROLES.find((x) => x.value === r)?.label ?? r;

export default function FuncionariosPage() {
  const qc = useQueryClient();
  const currentUser = useAdminUser();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['employees'] });
    qc.invalidateQueries({ queryKey: ['couriers'] });
  };

  const { data: employees } = useQuery({
    queryKey: ['employees'],
    queryFn: api.listEmployees,
  });

  const [form, setForm] = useState({
    name: '',
    username: '',
    password: '',
    role: 'MANAGER' as Role,
  });
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [rowError, setRowError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => api.createEmployee(form),
    onSuccess: () => {
      setForm({ name: '', username: '', password: '', role: 'MANAGER' });
      setError(null);
      invalidate();
    },
    onError: (e: Error) =>
      setError(e.message || 'Não foi possível criar (usuário já existe?).'),
  });

  const update = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Parameters<typeof api.updateEmployee>[1];
    }) => api.updateEmployee(id, payload),
    onSuccess: () => {
      setEditingId(null);
      setRowError(null);
      invalidate();
    },
    onError: (e: Error) =>
      setRowError(e.message || 'Não foi possível atualizar o funcionário.'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteEmployee(id),
    onSuccess: () => {
      setRowError(null);
      invalidate();
    },
    onError: (e: Error) =>
      setRowError(e.message || 'Não foi possível excluir o funcionário.'),
  });

  const startEdit = (e: Employee) => {
    setEditingId(e.id);
    setEditName(e.name);
    setEditUsername(e.username);
    setRowError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setRowError(null);
  };

  const saveEdit = (id: string) => {
    const trimmedName = editName.trim();
    const trimmedUsername = editUsername.trim();
    if (!trimmedName || !trimmedUsername) return;
    update.mutate({
      id,
      payload: { name: trimmedName, username: trimmedUsername },
    });
  };

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <h1 className="page-title">Funcionários</h1>

      {/* Cadastro */}
      <section className="card mt-4 grid grid-cols-1 gap-2 p-4 sm:grid-cols-[1fr_1fr_1fr_auto_auto]">
        <input
          className="input p-2"
          placeholder="Nome"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <input
          className="input p-2"
          placeholder="Usuário"
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
        />
        <input
          className="input p-2"
          type="password"
          placeholder="Senha (mín. 6)"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
        />
        <select
          className="input p-2"
          value={form.role}
          onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
        >
          {ROLES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
        <button
          className="btn-success px-3 py-2"
          disabled={
            create.isPending ||
            !form.name ||
            !form.username ||
            form.password.length < 6
          }
          onClick={() => create.mutate()}
        >
          Adicionar
        </button>
      </section>
      {error && <p className="mt-1 text-sm text-brand-red">{error}</p>}
      {rowError && <p className="mt-2 text-sm text-brand-red">{rowError}</p>}

      {/* Lista */}
      <div className="overflow-x-auto">
      <table className="mt-6 w-full min-w-[580px] text-sm">
        <thead>
          <tr className="border-b-2 border-brand-gold/60 text-left text-brand-ink/60">
            <th className="py-2">Nome</th>
            <th>Usuário</th>
            <th>Perfil</th>
            <th>Status</th>
            <th className="text-right">Ações</th>
          </tr>
        </thead>
        <tbody>
          {(employees ?? []).map((e) => {
            const isEditing = editingId === e.id;
            const isSelf = currentUser?.id === e.id;
            return (
              <tr key={e.id} className="border-b border-brand-cream-dark">
                <td className="py-2 pr-2">
                  {isEditing ? (
                    <input
                      className="input w-full p-1"
                      value={editName}
                      onChange={(ev) => setEditName(ev.target.value)}
                      placeholder="Nome"
                    />
                  ) : (
                    e.name
                  )}
                </td>
                <td className="pr-2 font-mono">
                  {isEditing ? (
                    <input
                      className="input w-full p-1 font-mono"
                      value={editUsername}
                      onChange={(ev) => setEditUsername(ev.target.value)}
                      placeholder="Usuário"
                    />
                  ) : (
                    e.username
                  )}
                </td>
                <td>
                  <select
                    className="input p-1"
                    value={e.role}
                    onChange={(ev) =>
                      update.mutate({
                        id: e.id,
                        payload: { role: ev.target.value as Role },
                      })
                    }
                  >
                    {ROLES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {roleLabel(r.value)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  {e.active ? (
                    <span className="font-semibold text-brand-green">ativo</span>
                  ) : (
                    <span className="text-brand-ink/40">inativo</span>
                  )}
                </td>
                <td className="space-x-2 whitespace-nowrap text-right">
                  {isEditing ? (
                    <>
                      <button
                        className="text-xs font-semibold text-brand-green underline"
                        disabled={
                          update.isPending ||
                          !editName.trim() ||
                          !editUsername.trim()
                        }
                        onClick={() => saveEdit(e.id)}
                      >
                        salvar
                      </button>
                      <button
                        className="text-xs text-brand-ink/60 underline"
                        onClick={cancelEdit}
                      >
                        cancelar
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className="text-xs text-brand-ink underline"
                        onClick={() => startEdit(e)}
                      >
                        editar
                      </button>
                      <button
                        className="text-xs text-brand-red underline"
                        onClick={() => {
                          const pwd = window.prompt('Nova senha (mín. 6):');
                          if (pwd && pwd.length >= 6) {
                            update.mutate({
                              id: e.id,
                              payload: { password: pwd },
                            });
                          }
                        }}
                      >
                        redefinir senha
                      </button>
                      <button
                        className="text-xs text-brand-ink/60 underline"
                        onClick={() =>
                          update.mutate({
                            id: e.id,
                            payload: { active: !e.active },
                          })
                        }
                      >
                        {e.active ? 'desativar' : 'ativar'}
                      </button>
                      {!isSelf && (
                        <button
                          className="text-xs text-brand-red underline"
                          disabled={remove.isPending}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Excluir o funcionário "${e.name}" (@${e.username})?`,
                              )
                            ) {
                              remove.mutate(e.id);
                            }
                          }}
                        >
                          excluir
                        </button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </main>
  );
}
