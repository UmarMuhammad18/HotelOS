import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import type { StaffMember, Task } from '../lib/types';
import { toast } from '../ui';
import { applyPatch, type TaskPatch } from './logic';

/** Changes a task on screen first, then on the server. Puts everything back if the server refuses. */
export function useTaskPatch() {
  const qc = useQueryClient();
  const staff = useApi<StaffMember[]>('/staff');
  return useMutation({
    mutationFn: ({ task, patch }: { task: Task; patch: TaskPatch }) => api<Task>(`/tasks/${task.id}`, { method: 'PATCH', body: patch }),
    onMutate: async ({ task, patch }) => {
      await qc.cancelQueries({ queryKey: ['tasks'] });
      const before = qc.getQueriesData<unknown>({ queryKey: ['tasks'] });
      const swap = (t: Task) => (t.id === task.id ? applyPatch(t, patch, staff.data) : t);
      qc.setQueriesData<unknown>({ queryKey: ['tasks'] }, (old: unknown) => (Array.isArray(old) ? old.map(swap) : old && typeof old === 'object' && 'id' in old ? swap(old as Task) : old));
      return { before };
    },
    onError: (e, _v, ctx) => { ctx?.before.forEach(([key, data]) => qc.setQueryData(key, data)); toast.error(e); },
    onSettled: () => Promise.all(['tasks', 'overview', 'rooms', 'guests', 'staff'].map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  });
}
