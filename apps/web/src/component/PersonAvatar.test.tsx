import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ChatUserAvatar } from "../features/chat/component/ChatUserItem.tsx";
import { PersonAvatar } from "./PersonAvatar.tsx";

describe("PersonAvatar and ChatUserAvatar unification", () => {
  it("renders the colorful person fallback icon when avatar_url is a Canvas default avatar", () => {
    const { container } = render(
      <PersonAvatar
        person={{
          name: "Daniel Carreño",
          avatar_url: "https://modulo7.ucab.edu.ve/images/messages/avatar-50.png",
        }}
      />,
    );

    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    const fallback = container.querySelector('[data-chat-avatar-fallback="person"]');
    expect(fallback).toBeInTheDocument();
    expect(fallback?.querySelector("svg")).toBeInTheDocument();
  });

  it("uses the exact same background color in PersonAvatar and ChatUserAvatar for the same person", () => {
    const person = {
      name: "Valentina Pérez",
      avatar_url: "https://modulo7.ucab.edu.ve/images/dotted_pic.png",
    };

    const personView = render(<PersonAvatar person={person} />);
    const chatView = render(<ChatUserAvatar name={person.name} avatarUrl={person.avatar_url} />);

    const personFallback = personView.container.querySelector(
      '[data-chat-avatar-fallback="person"]',
    );
    const chatFallback = chatView.container.querySelector('[data-chat-avatar-fallback="person"]');

    const personBg = Array.from(personFallback?.classList ?? []).find((cls) =>
      cls.startsWith("bg-"),
    );
    const chatBg = Array.from(chatFallback?.classList ?? []).find((cls) => cls.startsWith("bg-"));

    expect(personBg).toBeDefined();
    expect(personBg).toBe(chatBg);
  });

  it("renders custom non-default avatar images", () => {
    render(
      <PersonAvatar
        person={{
          name: "Andrea Pérez",
          avatar_url: "https://modulo7.ucab.edu.ve/images/users/40123-avatar.png",
        }}
      />,
    );

    const img = screen.getByRole("img", { name: "Andrea Pérez" });
    expect(img).toBeInTheDocument();
  });

  it("renders the group fallback icon when isGroup is true", () => {
    const { container } = render(
      <ChatUserAvatar
        name="Grupo Proyecto"
        avatarUrl="https://modulo7.ucab.edu.ve/images/users/40123-avatar.png"
        isGroup
      />,
    );

    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(container.querySelector('[data-chat-avatar-fallback="group"]')).toBeInTheDocument();
  });
});
