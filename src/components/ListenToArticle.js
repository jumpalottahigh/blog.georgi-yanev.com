import React, { useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import { FaHeadphones, FaPause, FaPlay, FaStop } from 'react-icons/fa'

const RATES = [1, 1.25, 1.5, 2]
const MAX_CHUNK_LENGTH = 220
const BLOCK_SELECTOR = 'h2, h3, h4, h5, h6, p, li'
const SKIP_SELECTOR =
  'ul, ol, pre, script, style, iframe, img, .gatsby-resp-image-wrapper, .footnote-ref'
const EMOJI_REGEX =
  /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}]/gu
const HIGHLIGHT_CLASS = 'tts-reading'

const textOf = (el) =>
  el.textContent.replace(EMOJI_REGEX, '').replace(/\s+/g, ' ').trim()

// Table of contents entries are blocks made only of in-page anchor links
const isTableOfContents = (el) => {
  if (/^table of contents$/i.test(textOf(el))) return true
  const anchors = [...el.querySelectorAll('a[href^="#"]')]
  if (!anchors.length) return false
  const anchorText = anchors.map(textOf).join(' ')
  return anchorText.replace(/\s+/g, '') === textOf(el).replace(/\s+/g, '')
}

const StyledListen = styled.div`
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0.5rem 0 1.25rem;

  button {
    align-items: center;
    background: transparent;
    border: 1px solid rgba(127, 127, 127, 0.35);
    border-radius: 999px;
    color: inherit;
    cursor: pointer;
    display: inline-flex;
    font: inherit;
    font-size: 0.9rem;
    gap: 8px;
    padding: 6px 14px;
    transition: border-color 125ms ease;
  }

  button:hover,
  button:focus-visible {
    border-color: #0175d8;
  }

  .dark-mode & button:hover,
  .dark-mode & button:focus-visible {
    border-color: var(--dark-mode-link-color);
  }
`

// Chrome cuts off long utterances, so long paragraphs are split into sentence-sized chunks
const splitIntoChunks = (text) => {
  const sentences = text.match(/[^.!?…]+(?:[.!?…]+["'”’)]*|$)\s*/g) || [text]
  const chunks = []
  let current = ''

  const push = (piece) => {
    if ((current + piece).length > MAX_CHUNK_LENGTH && current) {
      chunks.push(current.trim())
      current = ''
    }
    current += piece
  }

  sentences.forEach((sentence) => {
    if (sentence.length <= MAX_CHUNK_LENGTH) {
      push(sentence)
      return
    }
    sentence.split(/(?<=[,;:])\s+|\s+/).forEach((word) => push(`${word} `))
  })

  if (current.trim()) chunks.push(current.trim())
  return chunks
}

const buildQueue = (title) => {
  const content = document.querySelector('.blog-post-content')
  const queue = title ? [{ text: title, el: null }] : []
  if (!content) return queue

  content.querySelectorAll(BLOCK_SELECTOR).forEach((el) => {
    if (el.tagName === 'P' && el.parentElement.closest('li')) return
    if (isTableOfContents(el)) return

    const clone = el.cloneNode(true)
    clone.querySelectorAll(SKIP_SELECTOR).forEach((node) => node.remove())
    const text = textOf(clone)

    if (!/[\p{L}\p{N}]/u.test(text)) return
    splitIntoChunks(text).forEach((chunk) => queue.push({ text: chunk, el }))
  })

  return queue
}

const pickVoice = (lang) => {
  const voices = window.speechSynthesis.getVoices()
  const matching = voices.filter((voice) => voice.lang.startsWith(lang))
  return (
    matching.find((voice) =>
      /natural|neural|premium|enhanced|google/i.test(voice.name)
    ) ||
    matching.find((voice) => voice.default) ||
    matching[0] ||
    null
  )
}

const ListenToArticle = ({ title, lang = 'en' }) => {
  const [supported, setSupported] = useState(false)
  const [status, setStatus] = useState('idle')
  const [rateIndex, setRateIndex] = useState(0)

  const queueRef = useRef([])
  const indexRef = useRef(0)
  const runRef = useRef(0)
  const rateRef = useRef(RATES[0])
  const highlightedRef = useRef(null)

  const highlight = (el) => {
    if (highlightedRef.current === el) return
    highlightedRef.current?.classList.remove(HIGHLIGHT_CLASS)
    el?.classList.add(HIGHLIGHT_CLASS)
    highlightedRef.current = el
  }

  // Bumping the run id makes callbacks from cancelled utterances no-ops
  const halt = () => {
    runRef.current += 1
    window.speechSynthesis.cancel()
  }

  const speakFrom = (startIndex) => {
    halt()
    const run = runRef.current
    const voice = pickVoice(lang)

    const step = (i) => {
      if (run !== runRef.current) return
      const item = queueRef.current[i]
      if (!item) {
        stop()
        return
      }

      indexRef.current = i
      highlight(item.el)

      const utterance = new SpeechSynthesisUtterance(item.text)
      utterance.rate = rateRef.current
      utterance.lang = voice?.lang || lang
      if (voice) utterance.voice = voice
      utterance.onend = () => step(i + 1)
      utterance.onerror = () => step(i + 1)
      window.speechSynthesis.speak(utterance)
    }

    setStatus('playing')
    step(startIndex)
  }

  const play = () => {
    if (status === 'paused') {
      speakFrom(indexRef.current)
      return
    }
    queueRef.current = buildQueue(title)
    speakFrom(0)
  }

  const pause = () => {
    halt()
    setStatus('paused')
  }

  const stop = () => {
    halt()
    highlight(null)
    indexRef.current = 0
    setStatus('idle')
  }

  const changeRate = () => {
    const next = (rateIndex + 1) % RATES.length
    setRateIndex(next)
    rateRef.current = RATES[next]
    if (status === 'playing') speakFrom(indexRef.current)
  }

  useEffect(() => {
    if (!('speechSynthesis' in window)) return undefined
    setSupported(true)
    // Some browsers load voices asynchronously
    window.speechSynthesis.getVoices()

    return () => {
      runRef.current += 1
      window.speechSynthesis.cancel()
      highlightedRef.current?.classList.remove(HIGHLIGHT_CLASS)
    }
  }, [])

  if (!supported) return null

  return (
    <StyledListen>
      {status === 'playing' ? (
        <button type="button" onClick={pause}>
          <FaPause aria-hidden="true" /> Pause
        </button>
      ) : (
        <button type="button" onClick={play}>
          {status === 'paused' ? (
            <>
              <FaPlay aria-hidden="true" /> Resume
            </>
          ) : (
            <>
              <FaHeadphones aria-hidden="true" /> Listen to this article
            </>
          )}
        </button>
      )}
      {status !== 'idle' && (
        <>
          <button type="button" onClick={stop} aria-label="Stop">
            <FaStop aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={changeRate}
            aria-label="Change reading speed"
          >
            {RATES[rateIndex]}×
          </button>
        </>
      )}
    </StyledListen>
  )
}

export default ListenToArticle
