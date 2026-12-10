// Galeria de trabalhos por profissional (aparece na página de agendamento).
// Grátis: fotos comprimidas no aparelho e guardadas no Firestore, uma por documento.
// gallery/{id} = miniatura + dados (lista leve); galleryFull/{id} = foto grande (só ao abrir).
import { S, app } from './app.js';
import { esc, compressImage, sortBy, firstName } from './util.js';
import { icon, modal, toast, busy, confirmDialog, empty } from './ui.js';
import { friendlyError } from './data.js';
import { lightbox } from './lightbox.js';

export const GALLERY_MAX = 30;
export const galleryOn = () => app.has('galeria');
export const canEditGallery = (proId) => app.can('team') || (proId && proId === S.myPro);

export async function openGallery(proId) {
  const pro = app.pro(proId);
  if (!pro) return;
  const m = modal({ title: `Trabalhos de ${firstName(pro.name)}`, size: 'md', body: '<div class="spinner" style="margin:30px auto"></div>' });
  const draw = async () => {
    const list = sortBy(await S.db.list('gallery', { where: [['professionalId', '==', proId]] }).catch(() => []), '-order');
    const can = canEditGallery(proId);
    const body = m.$('.modal-b');
    body.innerHTML = `<div class="stack">
      <p class="small muted">Estas fotos aparecem na página de agendamento, para a cliente ver o trabalho de ${esc(firstName(pro.name))} antes de marcar. Use só fotos com autorização da cliente.</p>
      ${can ? `<label class="btn btn-primary ${list.length >= GALLERY_MAX ? 'disabled' : ''}" id="gal-add-l">${icon('camera', 16)} Adicionar fotos<input type="file" id="gal-add" accept="image/*,.heic,.heif" multiple class="sr" ${list.length >= GALLERY_MAX ? 'disabled' : ''}></label>
        <span class="tiny muted">${list.length} de ${GALLERY_MAX} fotos</span>` : ''}
      ${list.length ? `<div class="gal-grid">${list.map((g) => `<figure class="gal-item" data-g="${g.id}"><img src="${g.thumb}" alt="${esc(g.caption || 'Trabalho')}" loading="lazy">${g.caption ? `<figcaption>${esc(g.caption)}</figcaption>` : ''}${can ? `<button class="icon-btn sm gal-rm" data-rm="${g.id}" title="Remover" aria-label="Remover">${icon('trash', 14)}</button>` : ''}</figure>`).join('')}</div>` : empty('Nenhuma foto ainda.', 'image')}
    </div>`;
    body.querySelector('#gal-add')?.addEventListener('change', async (e) => {
      const files = [...e.target.files].slice(0, GALLERY_MAX - list.length); e.target.value = '';
      if (!files.length) return;
      const cap = files.length === 1 ? await askCaption() : '';
      if (cap === null) return;
      const lab = body.querySelector('#gal-add-l'); lab.classList.add('disabled');
      let n = 0;
      for (const [i, f] of files.entries()) {
        try {
          lab.innerHTML = `${icon('camera', 16)} Enviando ${i + 1} de ${files.length}…`;
          const full = await compressImage(f, { max: 1400, quality: 0.78, maxBytes: S.demo ? 120000 : 200000 });
          const th = await compressImage(f, { max: 420, quality: 0.7, maxBytes: 30000 });
          const id = S.db.newId('gallery'); const now = Date.now();
          await S.db.batch([
            { op: 'set', path: 'gallery', id, data: { professionalId: proId, thumb: th.data, caption: cap || '', createdAt: now, order: now, by: S.user.uid } },
            { op: 'set', path: 'galleryFull', id, data: { professionalId: proId, data: full.data, createdAt: now } },
          ]);
          n++;
        } catch (err) { toast(err.message || friendlyError(err), 'err', 6000); }
      }
      if (n) toast(n > 1 ? `${n} fotos publicadas.` : 'Foto publicada.');
      draw();
    });
    body.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async (e) => {
      e.stopPropagation();
      if (!(await confirmDialog({ title: 'Remover foto', text: 'A foto sai da página de agendamento.', ok: 'Remover', danger: true }))) return;
      try { await S.db.batch([{ op: 'delete', path: 'gallery', id: b.dataset.rm }, { op: 'delete', path: 'galleryFull', id: b.dataset.rm }]); draw(); } catch (err) { toast(friendlyError(err), 'err'); }
    });
    body.querySelectorAll('[data-g]').forEach((fg) => fg.onclick = () => lightbox(list, list.findIndex((x) => x.id === fg.dataset.g), S.db));
  };
  draw();
}

function askCaption() {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title: 'Legenda (opcional)', size: 'sm',
      body: '<label class="field"><span>O que foi feito</span><input id="gal-cap" maxlength="80" placeholder="Ex.: Mechas loiro perolado"></label>',
      footer: '<button class="btn btn-ghost" data-c>Cancelar</button><button class="btn btn-primary" data-ok>Publicar</button>',
      onClose: () => { if (!done) resolve(null); },
    });
    m.$('[data-c]').onclick = () => m.close();
    m.$('[data-ok]').onclick = () => { done = true; resolve(m.$('#gal-cap').value.trim()); m.close(); };
    setTimeout(() => m.$('#gal-cap')?.focus(), 50);
  });
}

