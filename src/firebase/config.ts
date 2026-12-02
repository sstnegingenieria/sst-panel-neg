import { initializeApp } from 'firebase/app'
import { getAuth, connectAuthEmulator } from 'firebase/auth'
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore'
import { getStorage, connectStorageEmulator } from 'firebase/storage'
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions'
import { mensajeCandadoEmulador } from '../utils/candadoEmulador'

// Candado de emulador (01-dic-2026): un build "de desarrollo" cuyo DEV quedó
// compilado en false apuntaría auth/Firestore a PRODUCCIÓN creyéndose de
// pruebas. Mejor morir aquí, ANTES de inicializar nada.
const candado = mensajeCandadoEmulador(import.meta.env.MODE, import.meta.env.DEV)
if (candado) throw new Error(candado)

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

export const app = initializeApp(firebaseConfig)

export const auth = getAuth(app)
export const db = getFirestore(app)
export const storage = getStorage(app)
export const functions = getFunctions(app)

// Desarrollo local: conectar a la Firebase Emulator Suite.
// Vite reemplaza `import.meta.env.DEV` por `false` en el build de producción,
// así que este bloque completo se elimina del bundle de prod (no afecta a los
// usuarios ni a auth/db en producción). Se usa 127.0.0.1 en vez de 'localhost'
// para evitar la resolución IPv6 (::1) en Windows, donde los emuladores solo
// escuchan en 127.0.0.1. Los puertos coinciden con firebase.json.
if (import.meta.env.DEV) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
  connectStorageEmulator(storage, '127.0.0.1', 9199)
  connectFunctionsEmulator(functions, '127.0.0.1', 5001)
}
