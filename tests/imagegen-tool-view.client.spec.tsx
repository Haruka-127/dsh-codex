// @vitest-environment jsdom

import { AttachmentId, type ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ImagegenToolView } from '../src/client/ImagegenToolView.tsx'
import { en, type OpenAICodexSettingsKey } from '../src/client/locales.ts'

type ViewProps = Parameters<typeof ImagegenToolView>[0]
type Block = ViewProps['block']
type PortalProps = Parameters<ReturnType<ViewProps['useDocumentPortal']>>[0]

function TestPortal({ children, onKeyDown }: PortalProps) {
  useEffect(() => {
    if (onKeyDown === undefined) return
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('keydown', onKeyDown) }
  }, [onKeyDown])
  return createPortal(children, document.body)
}

function useDisclosure(): ReturnType<ViewProps['useDisclosure']> {
  const [expanded, setExpanded] = useState(false)
  return { expanded, setExpanded, toggle: () => { setExpanded(value => !value) } }
}

function t(key: OpenAICodexSettingsKey, params: Record<string, unknown> = {}): string {
  return Object.entries(params).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), en[key])
}

function promptArgs(prompt: string): Block['args'] {
  // Only the streaming text reader is consumed by the view.
  const args: Pick<Block['args'], 'text'> = { text: key => key === 'prompt' ? prompt : undefined }
  return args as Block['args']
}

const attachment: ImageAttachmentRef = {
  attachmentId: AttachmentId('generated-image'), mediaType: 'image/png',
  bytes: 37, width: 64, height: 64, name: 'generated.png',
}

const common = {
  toolName: 'imagegen',
  callId: 'image-call',
  useDisclosure,
  useDocumentPortal: () => TestPortal,
  t,
}

afterEach(cleanup)

describe('imagegen Tool slot', () => {
  it('shows the partial prompt before the call provides complete argument JSON', () => {
    const block: Block = {
      phase: 'preparing', callId: common.callId, name: common.toolName,
      turn: 1, step: 1, time: 0, subCalls: [], args: promptArgs('a sky with...'),
    }
    const loadImage = vi.fn<ViewProps['loadImage']>()
    render(<ImagegenToolView {...common} block={block} loadImage={loadImage} openFile={() => {}} />)

    const details = screen.getByRole('button', { name: /a sky with\.\.\./ })
    fireEvent.click(details)
    expect(details.getAttribute('aria-expanded')).toBe('true')
    expect(screen.queryByText('IN')).toBeNull()
    expect(loadImage).not.toHaveBeenCalled()
  })

  it('passes the full attachment to the owner loader and uses the slot document portal', async () => {
    const block: Block = {
      kind: 'tool-result', seq: 1, time: 1, callId: common.callId, name: common.toolName,
      args: promptArgs('a sunset'), call: { name: common.toolName, argsRaw: '{"prompt":"a sunset"}' },
      callTime: 0, content: [
        { type: 'image', attachment },
        { type: 'text', text: '<output_path operation="create">/workspace/generated.png</output_path>' },
      ],
      isError: false, subCalls: [],
    }
    const loadImage = vi.fn<ViewProps['loadImage']>()
      .mockRejectedValueOnce(new Error('transient load error'))
      .mockResolvedValue('blob:generated-image')
    const openFile = vi.fn()
    const view = render(<ImagegenToolView {...common} block={block} loadImage={loadImage} openFile={openFile} />)

    fireEvent.click(await screen.findByRole('button', { name: en.imageLoadFailed }))
    expect(await screen.findByRole('img', { name: 'generated.png' })).toHaveProperty('src', 'blob:generated-image')
    expect(loadImage.mock.calls).toEqual([[attachment], [attachment]])

    const thumbnail = screen.getByRole('button', { name: 'Open generated.png' })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(thumbnail)
    const preview = screen.getByRole('dialog', { name: en.imagePreview })
    expect(view.container.contains(preview)).toBe(false)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(thumbnail)

    fireEvent.click(screen.getByRole('button', { name: '/workspace/generated.png' }))
    expect(openFile).toHaveBeenCalledExactlyOnceWith('/workspace/generated.png')
  })
})
