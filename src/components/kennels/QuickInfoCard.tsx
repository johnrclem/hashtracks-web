import Link from "next/link";
import { formatSchedule, displayDomain, type ScheduleSlot } from "@/lib/format";
import { parentKennelDisplay, type ParentKennelRef } from "@/lib/kennel-helpers";
import { SocialLinks } from "@/components/kennels/SocialLinks";
import {
  Calendar,
  Banknote,
  Globe,
  Landmark,
  Dog,
  Footprints,
  Crown,
  Megaphone,
  PartyPopper,
  Sparkles,
  GitFork,
  type LucideIcon,
} from "lucide-react";

interface QuickInfoCardProps {
  kennel: {
    scheduleDayOfWeek: string | null;
    scheduleTime: string | null;
    scheduleFrequency: string | null;
    scheduleRules?: ScheduleSlot[] | null;
    scheduleNotes: string | null;
    hashCash: string | null;
    paymentLink: string | null;
    website: string | null;
    foundedYear: number | null;
    dogFriendly: boolean | null;
    walkersWelcome: boolean | null;
    // Social fields for unified card
    facebookUrl: string | null;
    instagramHandle: string | null;
    twitterHandle: string | null;
    discordUrl: string | null;
    mailingListUrl: string | null;
    whatsappUrl: string | null;
    contactEmail: string | null;
    contactName: string | null;
    // Profile fields (#1415)
    gm: string | null;
    hareRaiser: string | null;
    signatureEvent: string | null;
    founder: string | null;
    parentKennelCode: string | null;
    // Description
    description: string | null;
  };
  // Resolved parent kennel for parentKennelCode lookup (#1415), hidden or not.
  // Null when no kennel has the code; the card then shows the code itself.
  parentKennel?: ParentKennelRef | null;
  regionColor?: string;
}

function ProfileInfoRow({ icon: Icon, label, value }: Readonly<{ icon: LucideIcon; label: string; value: string }>) {
  return (
    <div className="flex items-center gap-2.5 text-sm">
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground/70" />
      <span>{label}: {value}</span>
    </div>
  );
}

export function QuickInfoCard({ kennel, parentKennel, regionColor }: Readonly<QuickInfoCardProps>) {
  const schedule = formatSchedule(kennel);
  const parent = kennel.parentKennelCode ? parentKennelDisplay(kennel.parentKennelCode, parentKennel) : null;

  const hasInfoData =
    schedule ||
    kennel.hashCash ||
    kennel.website ||
    kennel.foundedYear ||
    kennel.dogFriendly === true ||
    kennel.walkersWelcome === true ||
    kennel.gm ||
    kennel.hareRaiser ||
    kennel.signatureEvent ||
    kennel.founder ||
    kennel.parentKennelCode;

  const hasSocialData =
    kennel.facebookUrl ||
    kennel.instagramHandle ||
    kennel.twitterHandle ||
    kennel.discordUrl ||
    kennel.whatsappUrl ||
    kennel.mailingListUrl ||
    kennel.contactEmail ||
    kennel.contactName;

  const hasDescription = !!kennel.description;

  if (!hasInfoData && !hasSocialData && !hasDescription) return null;

  return (
    <div
      className="rounded-xl border border-border/50 bg-card overflow-hidden"
      style={
        regionColor
          ? {
              borderLeftWidth: 3,
              borderLeftColor: regionColor,
            }
          : undefined
      }
    >
      <div className="p-4 sm:p-5 space-y-4">
        {/* Info rows */}
        {hasInfoData && (
          <div className="space-y-2.5">
            {schedule && (
              <div className="flex items-center gap-2.5 text-sm">
                <Calendar className="h-4 w-4 shrink-0 text-muted-foreground/70" />
                <span>{schedule}</span>
              </div>
            )}
            {kennel.scheduleNotes && (
              <p className="ml-[26px] text-xs text-muted-foreground">
                {kennel.scheduleNotes}
              </p>
            )}

            {kennel.hashCash && (
              <div className="flex items-center gap-2.5 text-sm">
                <Banknote className="h-4 w-4 shrink-0 text-muted-foreground/70" />
                <span>{kennel.hashCash} hash cash</span>
                {kennel.paymentLink && (
                  <a
                    href={kennel.paymentLink.startsWith("http") ? kennel.paymentLink : "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline"
                  >
                    Pay online &rarr;
                  </a>
                )}
              </div>
            )}

            {kennel.website && (
              <div className="flex items-center gap-2.5 text-sm">
                <Globe className="h-4 w-4 shrink-0 text-muted-foreground/70" />
                <a
                  href={kennel.website.startsWith("http") ? kennel.website : "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  {displayDomain(kennel.website)}
                </a>
              </div>
            )}

            {kennel.foundedYear && (
              <div className="flex items-center gap-2.5 text-sm">
                <Landmark className="h-4 w-4 shrink-0 text-muted-foreground/70" />
                <span>Est. {kennel.foundedYear}</span>
              </div>
            )}

            {(kennel.dogFriendly === true ||
              kennel.walkersWelcome === true) && (
              <div className="flex items-center gap-3 text-sm">
                {kennel.dogFriendly === true && (
                  <span className="flex items-center gap-1.5">
                    <Dog className="h-4 w-4 text-muted-foreground/70" />
                    Dog friendly
                  </span>
                )}
                {kennel.walkersWelcome === true && (
                  <span className="flex items-center gap-1.5">
                    <Footprints className="h-4 w-4 text-muted-foreground/70" />
                    Walkers welcome
                  </span>
                )}
              </div>
            )}

            {([
              ["GM", Crown, kennel.gm],
              ["Hare raiser", Megaphone, kennel.hareRaiser],
              ["Signature event", PartyPopper, kennel.signatureEvent],
              ["Founder", Sparkles, kennel.founder],
            ] as const).map(([label, icon, value]) =>
              value ? <ProfileInfoRow key={label} icon={icon} label={label} value={value} /> : null,
            )}

            {parent && (
              <div className="flex items-center gap-2.5 text-sm">
                <GitFork className="h-4 w-4 shrink-0 text-muted-foreground/70" />
                <span>
                  Parent kennel:{" "}
                  {parent.href ? (
                    <Link href={parent.href} className="text-primary hover:underline">
                      {parent.text}
                    </Link>
                  ) : (
                    parent.text
                  )}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Description */}
        {hasDescription && (
          <>
            {hasInfoData && (
              <hr className="border-border/40" />
            )}
            <p className="text-sm leading-relaxed text-muted-foreground whitespace-pre-line">
              {kennel.description}
            </p>
          </>
        )}

        {/* Social links */}
        {hasSocialData && (
          <>
            {(hasInfoData || hasDescription) && (
              <hr className="border-border/40" />
            )}
            <SocialLinks kennel={kennel} />
          </>
        )}
      </div>
    </div>
  );
}
