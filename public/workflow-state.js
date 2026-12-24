// Only client drafts and request identities are stored; execution stays on the workstation.
export function workflowStore(storage) {
  const key='tars-agent.workflow-v1';
  const read=()=>{try{const value=JSON.parse(storage.getItem(key)||'{}');return value&&typeof value==='object'?value:{};}catch{return {};}};
  const write=value=>{try{storage.setItem(key,JSON.stringify(value));return true;}catch{return false;}};
  return {
    read,
    draft(value){const state=read();state.draft=value;return write(state);},
    pending(value){const state=read();state.pending=value;return write(state);},
    release(id){const state=read();if(state.pending?.requestId!==id)return;delete state.pending;write(state);},
    complete(id){const state=read();if(state.pending?.requestId!==id)return;const submitted=state.pending;delete state.pending;if(state.draft?.prompt===submitted.prompt&&state.draft?.directory===submitted.directory&&state.draft?.model===submitted.model&&state.draft?.effort===submitted.effort)delete state.draft;write(state);},
    remote(id,text){const state=read();state.remote={...state.remote,[id]:text};if(!text)delete state.remote[id];return write(state);},
    clear(){try{storage.removeItem(key);}catch{}}
  };
}
