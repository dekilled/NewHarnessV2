// Files open in the editor with changes not saved yet: sent with each message, so Emma leaves them alone.
let dirty: string[] = [];
let of: string | null = null;
export const setEditing = (projectId: string | null, paths: string[]) => { of = projectId; dirty = paths; };
/** In a project: its open files. In the Chat, outside projects: the open files and the project they belong to. */
export const editingFiles = (projectId: string | null | undefined): { editing: string[]; editing_project?: string } =>
  projectId ? { editing: projectId === of ? dirty : [] } : of && dirty.length ? { editing: dirty, editing_project: of } : { editing: [] };
