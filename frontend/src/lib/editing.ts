// Files open in the editor with changes not saved yet: sent with each message, so Emma leaves them alone.
let dirty: string[] = [];
let of: string | null = null;
export const setEditing = (projectId: string | null, paths: string[]) => { of = projectId; dirty = paths; };
export const editingFiles = (projectId: string | null | undefined) => (projectId && projectId === of ? dirty : []);
