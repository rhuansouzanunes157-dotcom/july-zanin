import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, writeBatch } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
const env = await initializeTestEnvironment({ projectId: 'demo-jz2', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 } });
await env.clearFirestore();
const u = env.authenticatedContext('u1').firestore();
const b = writeBatch(u);
b.set(doc(u, 'settings/owner'), { uid: 'u1', createdAt: 1 });
b.set(doc(u, 'users/u1'), { name: 'July', role: 'admin', active: true, professionalId: 'p1', perms: {} });
b.set(doc(u, 'settings/salon'), { name: 'July Zanin' });
b.set(doc(u, 'professionals/p1'), { name: 'July' });
b.set(doc(u, 'staffPrivate/p1'), { phone: '' });
try { await assertSucceeds(b.commit()); console.log('ok   primeiro acesso cria a administradora'); } catch (e) { console.log('FAIL bootstrap', e.message); }
const u2 = env.authenticatedContext('u2').firestore();
const b2 = writeBatch(u2); b2.set(doc(u2, 'users/u2'), { role: 'admin', active: true });
try { await assertFails(b2.commit()); console.log('ok   segunda pessoa NÃO vira admin'); } catch (e) { console.log('FAIL', e.message); }
await env.cleanup();
