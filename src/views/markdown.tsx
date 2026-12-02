import type { ReactNode } from "react";

// A small renderer for the one kind of Markdown the privacy notice uses: headings, paragraphs,
// bullet lists, tables and **bold**. It builds React elements, never HTML strings.

const bold = (s: string): ReactNode[] => s.split(/(\*\*[^*]+\*\*)/).map((part, i) => (part.startsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part));

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function renderMarkdown(md: string): ReactNode[] {
  const lines = md.replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = out.length;
    if (!line.trim()) { i++; continue; }

    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      const Tag = `h${h[1].length}` as "h1" | "h2" | "h3";
      out.push(<Tag key={key}>{bold(h[2])}</Tag>);
      i++;
    } else if (line.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith("|")) { rows.push(cells(lines[i])); i++; }
      const [head, , ...body] = rows; // the second row is the |---| separator
      out.push(
        <div className="table-wrap" key={key} role="region" aria-label={head.join(", ")} tabIndex={0}>
          <table>
            <thead><tr>{head.map((c, j) => <th key={j} scope="col">{bold(c)}</th>)}</tr></thead>
            <tbody>{body.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{bold(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
    } else if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) { items.push(lines[i].replace(/^[-*]\s+/, "")); i++; }
      out.push(<ul key={key}>{items.map((it, j) => <li key={j}>{bold(it)}</li>)}</ul>);
    } else if (/^-{3,}$/.test(line.trim())) {
      out.push(<hr key={key} />);
      i++;
    } else {
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|\||[-*]\s+|-{3,}$)/.test(lines[i].trim())) { para.push(lines[i].trim()); i++; }
      out.push(<p key={key}>{bold(para.join(" "))}</p>);
    }
  }
  return out;
}
