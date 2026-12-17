"use client";

import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { buildSourceLinks } from "./source-links";

interface SourcesDropdownProps {
  sourceUrl: string | null;
  eventLinks: { id: string; url: string; label: string }[];
}

/**
 * Collapses all event source URLs into a single "Sources ▾" dropdown.
 * Deduplicates by URL, filters unsafe schemes, and renders a plain
 * button when there is exactly one source.
 */
export function SourcesDropdown({ sourceUrl, eventLinks }: SourcesDropdownProps) {
  const sources = buildSourceLinks(sourceUrl, eventLinks);

  if (sources.length === 0) return null;

  if (sources.length === 1) {
    return (
      <Button variant="outline" size="sm" asChild>
        <a href={sources[0].url} target="_blank" rel="noopener noreferrer">
          {sources[0].label}
        </a>
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          Sources <ChevronDown className="ml-1 h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {sources.map((source) => (
          <DropdownMenuItem key={source.url} asChild>
            <a href={source.url} target="_blank" rel="noopener noreferrer">
              {source.label}
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
