"use client";

import { ExternalLink, MessageSquare, Send, Sparkles, Trash2 } from "lucide-react";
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
      setError(Array.isArray(res.message) ? res.message.join(", ") : res.message || "No se pudo consultar a Dorothy.");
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
      <div className="page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px" }}>
        <div>
          <h1>Consultar a Dorothy</h1>
          <p className="subtitle">Haz preguntas sobre los resúmenes guardados en tu bóveda para validar qué recuerda Dorothy.</p>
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
        <div className="error-banner" style={{ marginBottom: "16px" }}>
          {error}
        </div>
      )}

      <div
        className="card"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "16px",
          minHeight: "62vh",
          maxHeight: "74vh",
        }}
      >
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: "14px",
            paddingRight: "4px",
          }}
        >
          {messages.length === 0 ? (
            <div className="empty-state" style={{ margin: "auto", maxWidth: "560px" }}>
              <MessageSquare size={28} style={{ marginBottom: "8px", opacity: 0.7 }} />
              <strong style={{ display: "block", marginBottom: "6px" }}>Prueba tus resúmenes con Dorothy</strong>
              <p className="subtitle" style={{ marginBottom: "16px" }}>
                Dorothy busca en los fragmentos indexados y responde citando las notas encontradas.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", textAlign: "left" }}>
                {EXAMPLE_QUESTIONS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    className="btn"
                    style={{ justifyContent: "flex-start", textAlign: "left", whiteSpace: "normal", height: "auto", padding: "10px 12px" }}
                    onClick={() => void sendQuestion(sample)}
                    disabled={loading}
                  >
                    <Sparkles size={14} style={{ flexShrink: 0 }} />
                    <span>{sample}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                style={{
                  alignSelf: msg.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "85%",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                  padding: "12px 14px",
                  borderRadius: "12px",
                  border: "1px solid var(--border)",
                  background: msg.role === "user" ? "var(--surface-hover, rgba(127,127,127,0.08))" : "var(--surface)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.78rem", opacity: 0.75 }}>
                  <strong>{msg.role === "user" ? "Tú" : "Dorothy"}</strong>
                </div>
                <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.55 }}>{msg.content}</div>

                {msg.role === "assistant" && msg.sources && msg.sources.length > 0 && (
                  <div
                    style={{
                      marginTop: "6px",
                      paddingTop: "10px",
                      borderTop: "1px solid var(--border)",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    <span className="microcopy" style={{ fontWeight: 600 }}>
                      Fuentes consultadas ({msg.sources.length})
                    </span>
                    {msg.sources.map((src) => (
                      <div
                        key={src.chunk_id}
                        style={{
                          padding: "8px 10px",
                          borderRadius: "8px",
                          border: "1px solid var(--border)",
                          fontSize: "0.85rem",
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                          <Link
                            href={routes.noteDetail(src.link_id)}
                            style={{
                              color: "var(--accent)",
                              fontWeight: 600,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              textDecoration: "none",
                            }}
                          >
                            <span>{src.title ?? "Nota sin título"}</span>
                            <ExternalLink size={12} />
                          </Link>
                          <span className="badge">{src.section_title}</span>
                        </div>
                        <p
                          className="subtitle"
                          style={{
                            margin: 0,
                            fontSize: "0.82rem",
                            display: "-webkit-box",
                            WebkitLineClamp: 3,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          }}
                        >
                          {src.chunk_text}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}

          {loading && (
            <div
              style={{
                alignSelf: "flex-start",
                padding: "12px 14px",
                borderRadius: "12px",
                border: "1px solid var(--border)",
              }}
            >
              <span className="subtitle">Dorothy está buscando en tus resúmenes...</span>
            </div>
          )}
          <div ref={threadEndRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(question);
          }}
          style={{
            display: "flex",
            gap: "10px",
            alignItems: "flex-end",
            paddingTop: "12px",
            borderTop: "1px solid var(--border)",
          }}
        >
          <textarea
            className="input"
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
            style={{ flex: 1, resize: "none" }}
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
