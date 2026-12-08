import { useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useOrganization, Member } from "@/contexts/OrganizationContext";
import MemberDetailsDialog from "@/components/MemberDetailsDialog";

export default function MemberSearch() {
  const { members, refreshData } = useOrganization();
  const [searchQuery, setSearchQuery] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);

  // Filter suggestions based on search query
  const suggestions =
    searchQuery.length > 0
      ? members
          .filter((member) =>
            member.name
              .toLowerCase()
              .includes(searchQuery.toLowerCase())
          )
          .slice(0, 5)
      : [];

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setShowSuggestions(value.length > 0);
  };

  const handleSelectMember = (member: Member) => {
    setSearchQuery(member.name);
    setShowSuggestions(false);
    setSelectedMemberId(member.dbId);
    setDetailsDialogOpen(true);
  };

  const handleDialogClose = (open: boolean) => {
    setDetailsDialogOpen(open);
    if (!open) {
      setSelectedMemberId(null);
    }
  };

  return (
    <>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          placeholder="Search member by name..."
          aria-label="Search member by name"
          className="w-72 pl-8"
          value={searchQuery}
          onChange={(e) => handleSearchChange(e.target.value)}
          onFocus={() => searchQuery.length > 0 && setShowSuggestions(true)}
          onBlur={() => {
            setTimeout(() => setShowSuggestions(false), 200);
          }}
        />
        {showSuggestions && suggestions.length > 0 && (
          <div
            className="absolute top-full left-0 right-0 z-50 mt-1.5 max-h-72 overflow-y-auto rounded-lg border border-border bg-popover shadow-lg"
            onMouseDown={(e) => e.preventDefault()}>
            {suggestions.map((member) => (
              <button
                key={member.id}
                type="button"
                onClick={() => handleSelectMember(member)}
                className="flex w-full items-center gap-3 border-b border-ledger-rule px-3 py-2 text-left transition-colors duration-100 last:border-b-0 hover:bg-muted">
                <Avatar className="h-8 w-8 flex-shrink-0 rounded-sm border border-border">
                  <AvatarImage src={member.profilePicture} className="object-cover" />
                  <AvatarFallback className="rounded-sm bg-muted">
                    <span className="text-xs font-semibold text-primary">
                      {member.name
                        .split(" ")
                        .map((n) => n[0])
                        .join("")}
                    </span>
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="truncate text-[13px] font-semibold text-foreground">
                    {member.name}
                  </p>
                  {(member.fatherName || member.leftOn) && (
                    <p className="text-xs text-muted-foreground truncate">
                      {member.fatherName ? `s/o ${member.fatherName}` : ""}
                      {member.leftOn ? `${member.fatherName ? " · " : ""}left MSO` : ""}
                    </p>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      <MemberDetailsDialog
        memberId={selectedMemberId}
        open={detailsDialogOpen}
        onOpenChange={handleDialogClose}
        onChanged={refreshData}
      />
    </>
  );
}
