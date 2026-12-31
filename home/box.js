// Files reports in the owner's Box through its connector. Decoy only adds files there and never reads one.
const FOLDERS = { checks: 'Checks', mornings: 'Mornings' };

export function createBox({ config, store, fetch = globalThis.fetch }) {
  const made = new Set(); // where folder ids are kept

  async function call(path, body, headers = {}) {
    const res = await fetch(`${config.boxBaseUrl}${path}`, { method: 'POST', body, headers, redirect: 'error', signal: AbortSignal.timeout(20_000) });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, data };
  }
  // Box says which file or folder is in the way when a name is taken.
  const taken = ({ status, data }) => (status === 409 ? [data.context_info?.conflicts].flat()[0]?.id : undefined);

  async function folder(name, parent) {
    const key = `box:folder:${parent}:${name}`;
    made.add(key);
    const known = store.get(key);
    if (known) return known;
    const answer = await call('/2.0/folders', JSON.stringify({ name, parent: { id: parent } }), { 'content-type': 'application/json' });
    const id = answer.ok ? answer.data.id : taken(answer);
    if (!/^\d+$/.test(id ?? '')) throw new Error(`Box returned ${answer.status} to a new folder`);
    store.set(key, id);
    return id;
  }

  const form = (attributes, text, type) => {
    const body = new FormData();
    body.set('attributes', JSON.stringify(attributes)); // Box wants this part first
    body.set('file', new Blob([text], { type }), attributes.name);
    return body;
  };

  async function put(parent, name, text, type) {
    const first = await call('/upload/files/content', form({ name, parent: { id: parent } }, text, type));
    if (first.ok) return;
    const id = taken(first);
    if (first.status === 404) for (const key of made) store.set(key, null); // someone deleted a folder: make it again next time
    if (!/^\d+$/.test(id ?? '')) throw new Error(`Box returned ${first.status} to a new file`);
    const next = await call(`/upload/files/${id}/content`, form({ name }, text, type));
    if (!next.ok) throw new Error(`Box returned ${next.status} to a new version`);
  }

  return {
    name: 'box',
    enabled: () => !!config.boxBaseUrl,
    /** @param files [{name, text, type}] put together in one of the two folders */
    async file(where, files) {
      const parent = await folder(FOLDERS[where], await folder('Decoy', '0'));
      for (const f of files) await put(parent, f.name, f.text, f.type);
    },
  };
}
