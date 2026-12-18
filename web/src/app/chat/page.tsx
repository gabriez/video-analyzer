"use client";

import { ExternalLink, MessageSquare, Send, Sparkles, Trash2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";

import { AppShell } from "@/components/AppShell";
import { linksApi } from "@/lib/api/LinksApiCalls";
import { routes } from "@/shared/constants";
import type { RagSourceChunk } from "@/types/api";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: RagSourceChunk[];
}

const EXAMPLE_QUESTIONS = [
  "¿Qué herramientas o comandos se mencionan en mis videos guardados?",
  "Resume las ideas principales del último video sobre arquitectura o IA",
  "¿Qué buenas prácticas tengo guardadas en mi bóveda?",
];

export default function ChatPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  function scrollToBottom() {
    requestAnimationFrame(() => {
      threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
    });
  }

  async function sendQuestion(rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || loading) {
      return;
    }

    setError(null);
    setQuestion("");

    const userMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: trimmed,
    };

    setMessages((prev) => [...prev, userMessage]);
    setLoading(true);
    scrollToBottom();

    const res = await linksApi.queryNotes(trimmed);
    setLoading(false);

    if (!res.status || !res.data) {
      setError(Array.isArray(res.message) ? res.message.join(", ") : res.message || "No se pudo consultar a Dorothy Bot.");
      return;
    }

    const assistantMessage: ChatMessage = {
      id: `assistant-${Date.now()}`,
      role: "assistant",
      content: res.data.answer,
      sources: res.data.sources,
    };

    setMessages((prev) => [...prev, assistantMessage]);
    scrollToBottom();
  }

  return (
    <AppShell>
      <div className="page-header flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1>Consultar a Dorothy Bot</h1>
          <p className="subtitle">Haz preguntas sobre los resúmenes guardados en tu bóveda para validar qué recuerda Dorothy Bot.</p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              setMessages([]);
              setError(null);
            }}
            disabled={loading}
          >
            <Trash2 size={15} />
            <span>Limpiar chat</span>
          </button>
        )}
      </div>

      {error && (
        <div className="error-banner mb-4" role="alert">
          {error}
        </div>
      )}

      <div className="card flex h-[calc(100dvh-13.5rem)] min-h-[420px] flex-col gap-4">
        <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto pr-1" aria-live="polite">
          {messages.length === 0 ? (
            <div className="m-auto max-w-xl py-4 text-center">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-surface p-2">
                <Image src="/Dorothy.png" alt="Dorothy Bot" width={40} height={40} className="object-contain" />
              </div>
              <strong className="mb-1.5 block text-base">Prueba tus resúmenes con Dorothy Bot</strong>
              <p className="subtitle mb-4">
                Busca en los fragmentos indexados (<span className="mono">note_chunks_vec</span> + <span className="mono">note_chunks_fts</span>) y
                responde citando las notas encontradas.
              </p>
              <div className="flex flex-col gap-2 text-left">
                {EXAMPLE_QUESTIONS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    className="btn h-auto justify-start whitespace-normal px-3.5 py-2.5 text-left"
                    onClick={() => void sendQuestion(sample)}
                    disabled={loading}
                  >
                    <Sparkles size={14} className="shrink-0 text-fin" />
                    <span>{sample}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex max-w-[92%] sm:max-w-[85%] flex-col gap-2 rounded-xl border border-border px-3.5 py-3 ${
                  msg.role === "user" ? "self-end bg-accent-soft" : "self-start bg-surface"
                }`}
              >
                <div className="flex items-center gap-2 text-xs text-ink-muted">
                  <MessageSquare size={12} className={msg.role === "assistant" ? "text-accent" : "text-ink-muted"} />
                  <strong>{msg.role === "user" ? "Tú" : "Dorothy Bot"}</strong>
                </div>
                <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>

                {msg.role === "assistant" && msg.sources && msg.sources.length > 0 && (
                  <div className="mt-1.5 flex flex-col gap-2 border-t border-border pt-2.5">
                    <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Fuentes consultadas ({msg.sources.length})</span>
                    {msg.sources.map((src) => (
                      <div key={src.chunk_id} className="flex flex-col gap-1 rounded-lg border border-border bg-surface-elevated px-2.5 py-2 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Link
                            href={routes.noteDetail(src.link_id)}
                            className="inline-flex items-center gap-1 font-semibold text-accent no-underline hover:underline"
                          >
                            <span>{src.title ?? "Nota sin título"}</span>
                            <ExternalLink size={12} />
                          </Link>
                          <span className="badge badge-neutral shrink-0">{src.section_title}</span>
                        </div>
                        <p className="subtitle m-0 line-clamp-3 text-xs">{src.chunk_text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}

          {loading && (
            <div className="self-start rounded-xl border border-border bg-surface px-3.5 py-3">
              <span className="subtitle">Dorothy Bot está buscando en tus resúmenes...</span>
            </div>
          )}
          <div ref={threadEndRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(question);
          }}
          className="flex items-end gap-2.5 border-t border-border pt-3"
        >
          <textarea
            aria-label="Pregunta para Dorothy Bot"
            className="input flex-1 resize-none"
            rows={2}
            maxLength={1000}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendQuestion(question);
              }
            }}
            placeholder="Pregunta algo sobre tus videos guardados... (Enter para enviar)"
            disabled={loading}
          />
          <button type="submit" className="btn btn-primary" disabled={loading || !question.trim()}>
            <Send size={15} />
            <span>{loading ? "Consultando..." : "Enviar"}</span>
          </button>
        </form>
      </div>
    </AppShell>
  );
}
