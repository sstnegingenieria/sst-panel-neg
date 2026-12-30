// La app guarda cédula, seguridad social y curso en `users/{uid}.documentos.*`;
// el panel los buscaba en la raíz del usuario y no los mostraba nunca.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import TecnicoPerfilModal from '../TecnicoPerfilModal'
import type { Tecnico } from '../UsuariosPendientes'
import { urlDocumento } from '../../utils/documentosUsuario'

const URL_APP = 'https://ejemplo.test/cedula.pdf'

const tecnico = (extra: Partial<Tecnico>) =>
  ({ id: 'u1', nombre: 'Técnico de prueba', email: 't@ejemplo.test', rol: 'tecnico', estado: 'activo', ...extra }) as Tecnico

const enlacesVer = (t: Tecnico) => {
  render(<TecnicoPerfilModal isOpen onClose={() => {}} tecnico={t} obras={[]} />)
  return screen.queryAllByRole('link', { name: /ver/i }).map(a => a.getAttribute('href'))
}

describe('documentos que sube la app', () => {
  it('el perfil enlaza el que está en documentos.*', () => {
    expect(enlacesVer(tecnico({ documentos: { cedula_url: URL_APP } }))).toEqual([URL_APP])
  })

  it('sigue leyendo un enlace guardado en la raíz', () => {
    expect(urlDocumento({ cedula_url: URL_APP }, 'cedula_url')).toBe(URL_APP)
  })

  it('no enlaza algo que no sea https (el campo lo puede escribir su dueño)', () => {
    expect(urlDocumento({ documentos: { cedula_url: 'javascript:alert(1)' } }, 'cedula_url')).toBeUndefined()
    expect(urlDocumento({ cedula_url: 'data:text/html,x' }, 'cedula_url')).toBeUndefined()
  })
})
