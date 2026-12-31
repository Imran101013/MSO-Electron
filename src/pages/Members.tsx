import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ChevronLeft, ChevronRight, Search, Pencil, Trash2, Eye, Upload, Loader2, Users, PiggyBank, UserPlus, Banknote, X, MessageCircle } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { DEFAULT_MEMBER_ADDRESS, ORGANIZATION_CONFIG } from "@/config/organization";
import StatCard from "@/components/StatCard";
import CountUp from "@/components/CountUp";
import AmountsNote from "@/components/AmountsNote";
import { useOnce } from "@/hooks/useOnce";

import { useSettings } from "@/contexts/SettingsContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useAuth } from "@/contexts/AuthContext";
import { format } from "date-fns";
import { DatePicker } from "@/components/ui/date-picker";
import { useLoans, parseLocalDate } from "@/hooks/useLoans";
import { useMembers, memberHasRecords, DbMember, type AddedMember } from "@/hooks/useMembers";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useBooksConfig } from "@/lib/books";
import { dbQuery } from "@/lib/db";
import { PHOTO_ACCEPT, photoFromFile } from "@/lib/memberPhoto";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { memberTone, toneClass } from "@/lib/tones";
import MemberDetailsDialog from "@/components/MemberDetailsDialog";
import SendStatementsDialog from "@/components/SendStatementsDialog";
import ViewReportButton from "@/components/ViewReportButton";

// A CNIC as it is typed or pasted, written 12345-1234567-1: digits only, dashes put in.
const cnicInput = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 13);
  return [d.slice(0, 5), d.slice(5, 12), d.slice(12)].filter(Boolean).join("-");
};

// Up to two initials (first and last name) so long names still fit the 44px photo square.
const initials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "").slice(0, 2)).toUpperCase();
};

type WhatsAppBridge = { shareWhatsApp?: (text: string, phone?: string) => Promise<{ error?: string }> };

const formSchema = z.object({
  name: z.string().min(ORGANIZATION_CONFIG.MINIMUM_NAME_LENGTH, `Name must be at least ${ORGANIZATION_CONFIG.MINIMUM_NAME_LENGTH} characters`),
  fatherName: z.string().min(ORGANIZATION_CONFIG.MINIMUM_NAME_LENGTH, `Father name must be at least ${ORGANIZATION_CONFIG.MINIMUM_NAME_LENGTH} characters`),
  dob: z.date().optional(),
  cnic: z
    .string()
    .trim()
    .refine((v) => v === "" || ORGANIZATION_CONFIG.CNIC_PATTERN.test(v), "Enter all 13 digits, e.g. 12345-1234567-1"),
  phone: z
    .string()
    .trim()
    .refine((v) => ORGANIZATION_CONFIG.PHONE_PATTERNS.ALL.test(v.replace(/[\s-]/g, "")), "Enter a Pakistani number, e.g. 03001234567 or +923001234567"),
  address: z.string().min(1, "Address is required"),
  joinDate: z.date({ required_error: "Join date is required" }),
  profilePicture: z.string().optional(),
});

type MemberFormValues = z.infer<typeof formSchema>;

/** A field's label (MSO Ledger): 11px semibold above the control, with "(optional)" in muted text. */
function FieldLabel({ children, optional }: { children: ReactNode; optional?: boolean }) {
  return (
    <FormLabel className="text-label-sm text-foreground">
      {children}
      {optional && <span className="ml-1 font-normal text-muted-foreground">(optional)</span>}
    </FormLabel>
  );
}

/** A group of fields in the member form, under a small uppercase caption. */
function FieldGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="border-b border-border pb-1.5 font-body text-[11px] font-semibold uppercase leading-[15px] tracking-wider text-muted-foreground">{title}</h3>
      <div className="grid grid-cols-12 gap-3">{children}</div>
    </section>
  );
}

export default function Members() {
  const navigate = useNavigate();
  const { members, isLoading, fetchMembers, addMember, updateMember, deleteMember } = useMembers();
  const { isAdmin } = useAuth();
  const [open, setOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<DbMember | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [memberToDelete, setMemberToDelete] = useState<(DbMember & { hasRecords: boolean; fee: number }) | null>(null);
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);
  const [statementsOpen, setStatementsOpen] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  // Current members, or those who left MSO (settled, never deleted).
  const [list, setList] = useState<"current" | "left">("current");
  const [profilePicturePreview, setProfilePicturePreview] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const { settings } = useSettings();
  // The shared records (Reserve Fund, Dashboard, reports) load once: refreshed after a member is
  // added, changed or deleted, since a registration fee moves the reserve fund with them.
  const { refreshData } = useOrganization();
  const { config: books } = useBooksConfig();
  const membersPerPage = settings.membersPerPage || ORGANIZATION_CONFIG.MEMBERS_PER_PAGE;

  const activeMembers = members.filter((m) => !m.left_on);
  const leftMembers = members.filter((m) => !!m.left_on);
  const filteredMembers = (list === "left" ? leftMembers : activeMembers).filter((m) => m.name.toLowerCase().includes(searchQuery.toLowerCase()));
  const totalPages = Math.ceil(filteredMembers.length / membersPerPage);
  const currentMembers = filteredMembers.slice((currentPage - 1) * membersPerPage, currentPage * membersPerPage);
  // What each member owes on active and defaulted loans, for their card and the summary.
  const { loans, isOverdue, isLoading: loansLoading, fetchLoans } = useLoans();
  const owing = new Map<string, { active: number; defaulted: number; overdue: boolean }>();
  for (const l of loans) {
    if ((l.status !== "active" && l.status !== "defaulted") || Number(l.remaining_amount) <= 0.005) continue;
    const o = owing.get(l.member_id) ?? { active: 0, defaulted: 0, overdue: false };
    o[l.status] += Number(l.remaining_amount);
    if (isOverdue(l)) o.overdue = true;
    owing.set(l.member_id, o);
  }
  const borrowers = activeMembers.filter((m) => (owing.get(m.id)?.active ?? 0) > 0);
  const overdueCount = borrowers.filter((m) => owing.get(m.id)?.overdue).length;
  const totalContributions = members.reduce((s, m) => s + m.total_budget, 0);

  const form = useForm<MemberFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: "", fatherName: "", dob: undefined, cnic: "", phone: "", address: DEFAULT_MEMBER_ADDRESS, joinDate: undefined, profilePicture: "" },
  });

  const sendMemberDetailsViaWhatsApp = async (member: AddedMember) => {
    const api = (window as unknown as { electronAPI?: WhatsAppBridge }).electronAPI;
    if (!member.phone || !api?.shareWhatsApp) return;
    const fee = Number(member.registration_fee) || 0;
    const feeLine = fee > 0 ? `\nRegistration fee received: ${settings.currency} ${fee.toLocaleString()}` : "";
    const message = `Hello ${member.name}, your membership details have been recorded.\n\nName: ${member.name}\nFather: ${member.father_name}\nCNIC: ${member.cnic || "N/A"}\nPhone: ${member.phone}\nAddress: ${member.address || "N/A"}\nJoin Date: ${format(parseLocalDate(member.join_date.slice(0, 10)), settings.dateFormat)}${feeLine}`;
    // Opens the member's own chat with the message typed in; the user presses Send in WhatsApp.
    const res = await api.shareWhatsApp(message, member.phone).catch((err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }));
    if (res.error) toast({ title: "WhatsApp not opened", description: `${member.name} was added. ${res.error}`, variant: "destructive" });
    else toast({ title: "WhatsApp opened", description: `${member.name} was added. Press Send in WhatsApp to send them their details.` });
  };

  const onSubmit = useOnce(async (data: MemberFormValues) => {
    setIsSubmitting(true);
    const formData = {
      name: data.name, father_name: data.fatherName, cnic: data.cnic, phone: data.phone,
      address: data.address, dob: data.dob ? format(data.dob, "yyyy-MM-dd") : null,
      join_date: format(data.joinDate, "yyyy-MM-dd"), profile_picture: data.profilePicture,
    };
    let saved = false;
    if (editingMember) {
      saved = await updateMember(editingMember.id, formData);
    } else {
      const createdMember = await addMember(formData);
      saved = !!createdMember;
      if (createdMember) {
        await sendMemberDetailsViaWhatsApp(createdMember);
      }
    }
    setIsSubmitting(false);
    // Not saved: the form stays open with what was typed, and the message says why.
    if (!saved) return;
    refreshData().catch(() => {});
    form.reset();
    setOpen(false);
    setEditingMember(null);
    setProfilePicturePreview("");
  });

  const handleEdit = (member: DbMember) => {
    setEditingMember(member);
    form.reset({
      name: member.name, fatherName: member.father_name, dob: member.dob ? new Date(member.dob) : undefined,
      cnic: member.cnic || "", phone: member.phone || "", address: member.address || DEFAULT_MEMBER_ADDRESS,
      joinDate: new Date(member.join_date), profilePicture: member.profile_picture || "",
    });
    setProfilePicturePreview(member.profile_picture || "");
    setOpen(true);
  };

  // Only a member with nothing recorded can be deleted (one added by mistake); for anyone else the
  // dialog explains Leaves MSO instead. One who paid a registration fee is removed with Undo in the
  // Audit Log, since the reserve fund changes.
  const handleDeleteClick = async (member: DbMember) => {
    const hasRecords = await memberHasRecords(member.id).catch(() => true);
    const [fee] = await dbQuery<{ amount: number }>(
      "SELECT amount FROM public.reserve_transactions WHERE member_id = $1 AND transaction_type = 'registration_fee'",
      [member.id],
    ).catch(() => []);
    setMemberToDelete({ ...member, hasRecords, fee: Number(fee?.amount) || 0 });
    setDeleteDialogOpen(true);
  };
  const handleDeleteConfirm = async () => {
    if (memberToDelete && !memberToDelete.hasRecords && !memberToDelete.fee) {
      if (await deleteMember(memberToDelete.id, memberToDelete.name)) refreshData().catch(() => {});
      setMemberToDelete(null);
    }
    setDeleteDialogOpen(false);
  };
  const openLeaving = () => {
    if (memberToDelete) handleViewDetails(memberToDelete);
    setDeleteDialogOpen(false);
  };

  const handleViewDetails = (member: DbMember) => {
    setSelectedMemberId(member.id);
    setDetailsDialogOpen(true);
  };

  const handleDialogClose = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) { setEditingMember(null); setProfilePicturePreview(""); form.reset(); }
  };

  // The photo is kept in the member's record (lib/memberPhoto.ts); it is saved with the form.
  const handleProfilePictureChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const photo = await photoFromFile(file);
      setProfilePicturePreview(photo);
      form.setValue("profilePicture", photo, { shouldDirty: true });
    } catch (err) {
      toast({ title: "Photo not added", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  const removeProfilePicture = () => {
    setProfilePicturePreview("");
    form.setValue("profilePicture", "", { shouldDirty: true });
  };

  const day = (key: string) => format(new Date(key), settings.dateFormat);

  // Under the Add Member form: the registration fee the new member pays (hooks/useMembers.ts).
  const joinPicked = form.watch("joinDate");
  const feeNote: ReactNode = (() => {
    if (editingMember) return null;
    const fee = Number(settings.registrationFee) || 0;
    if (fee <= 0) return "No registration fee is set (Settings)";
    const join = joinPicked ? format(joinPicked, "yyyy-MM-dd") : null;
    if (books.cutoverDate && join && join <= books.cutoverDate) return "No registration fee: joined on or before the cut-over (paper registers)";
    return <>Registration fee <span className="figure font-semibold text-foreground">{settings.currency} {fee.toLocaleString()}</span>, paid in full on joining, goes to the reserve fund</>;
  })();

  if (isLoading) return <div className="flex items-center justify-center h-64"><Loader2 className="w-8 h-8 animate-spin text-tone" /></div>;

  return (
    <div className="flex flex-col gap-5">
      {/* Page head */}
      <div className="ledger-head flex flex-wrap items-end justify-between gap-4 pb-3">
        <div>
          <h1 className="font-headline text-headline-lg text-foreground">Members</h1>
          <p className="text-body-md text-muted-foreground">Manage organisation members · <AmountsNote /></p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewReportButton request={{ kind: "member-register" }} label="Register of Members (PDF)" size="default" />
          {isAdmin && (
            <Button variant="outline" className="text-success hover:text-success" onClick={() => setStatementsOpen(true)}>
              <MessageCircle /> Send statements
            </Button>
          )}
          {isAdmin && (
            <Dialog open={open} onOpenChange={handleDialogClose}>
              <DialogTrigger asChild>
                <Button><UserPlus /> Add Member</Button>
              </DialogTrigger>
              <DialogContent className="flex max-h-[92vh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
                <div className="shrink-0 border-b border-border px-5 py-3.5 pr-14">
                  <DialogTitle>{editingMember ? "Edit Member" : "Add New Member"}</DialogTitle>
                  <DialogDescription>{editingMember ? "Update member information" : "Create a new member profile"}</DialogDescription>
                </div>
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
                    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5 [&>*]:shrink-0">
                      <FieldGroup title="Personal information">
                        <FormField control={form.control} name="name" render={({ field }) => (
                          <FormItem className="col-span-12 space-y-1 sm:col-span-6"><FieldLabel>Full Name</FieldLabel><FormControl><Input placeholder="Enter member name" {...field} /></FormControl><FormMessage className="text-xs" /></FormItem>
                        )} />
                        <FormField control={form.control} name="fatherName" render={({ field }) => (
                          <FormItem className="col-span-12 space-y-1 sm:col-span-6"><FieldLabel>Father Name</FieldLabel><FormControl><Input placeholder="Enter father name" {...field} /></FormControl><FormMessage className="text-xs" /></FormItem>
                        )} />
                        <FormField control={form.control} name="dob" render={({ field }) => (
                          <FormItem className="col-span-12 space-y-1 sm:col-span-6"><FieldLabel optional>Date of Birth</FieldLabel><FormControl><DatePicker date={field.value} onDateChange={field.onChange} placeholder="Select DOB" /></FormControl><FormMessage className="text-xs" /></FormItem>
                        )} />
                        <FormField control={form.control} name="joinDate" render={({ field }) => (
                          <FormItem className="col-span-12 space-y-1 sm:col-span-6"><FieldLabel>Joining Date</FieldLabel><FormControl><DatePicker date={field.value} onDateChange={field.onChange} placeholder="Select join date" disabledAfter={format(new Date(), "yyyy-MM-dd")} /></FormControl><FormMessage className="text-xs" /></FormItem>
                        )} />
                      </FieldGroup>

                      <FieldGroup title="Identity & contact">
                        <FormField control={form.control} name="cnic" render={({ field }) => (
                          <FormItem className="col-span-12 space-y-1 sm:col-span-6"><FieldLabel optional>CNIC Number</FieldLabel><FormControl><Input placeholder="12345-1234567-1" inputMode="numeric" {...field} onChange={(e) => field.onChange(cnicInput(e.target.value))} className="font-mono" /></FormControl><FormMessage className="text-xs" /></FormItem>
                        )} />
                        <FormField control={form.control} name="phone" render={({ field }) => (
                          <FormItem className="col-span-12 space-y-1 sm:col-span-6"><FieldLabel>Phone</FieldLabel><FormControl><Input placeholder="0300 1234567" {...field} className="font-mono" /></FormControl><FormMessage className="text-xs" /></FormItem>
                        )} />
                      </FieldGroup>

                      <FieldGroup title="Profile picture">
                        {/* The photo picker: the square as it will show, and the file chooser. */}
                        <div className="col-span-12 flex items-center gap-4 rounded-lg border border-border bg-muted/60 p-3">
                          <Avatar className="h-14 w-14 shrink-0 rounded-sm border border-border">
                            <AvatarImage src={profilePicturePreview || undefined} className="object-cover" />
                            <AvatarFallback className="rounded-sm bg-card"><Upload className="h-5 w-5 text-muted-foreground" /></AvatarFallback>
                          </Avatar>
                          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <input ref={photoInput} type="file" accept={PHOTO_ACCEPT} onChange={handleProfilePictureChange} className="sr-only" tabIndex={-1} aria-hidden />
                              <Button type="button" variant="outline" size="sm" onClick={() => photoInput.current?.click()}>
                                <Upload /> {profilePicturePreview ? "Choose another photo" : "Choose photo"}
                              </Button>
                              {profilePicturePreview && (
                                <Button type="button" variant="ghost" size="sm" className="text-destructive hover:bg-destructive-soft" onClick={removeProfilePicture}>
                                  <X /> Remove photo
                                </Button>
                              )}
                            </div>
                            <p className="text-body-sm text-muted-foreground">JPG, PNG, WebP or GIF. Cropped to a square and kept on this computer.</p>
                          </div>
                        </div>
                      </FieldGroup>
                    </div>
                    <div className="flex shrink-0 items-center justify-end gap-3 border-t border-border bg-muted/50 px-5 py-3">
                      {feeNote && <p className="mr-auto min-w-0 text-body-sm text-muted-foreground">{feeNote}</p>}
                      <div className="flex shrink-0 gap-2">
                        <Button type="button" variant="outline" onClick={() => handleDialogClose(false)}>Cancel</Button>
                        <Button type="submit" disabled={isSubmitting}>
                          {isSubmitting ? <><Loader2 className="animate-spin" />{editingMember ? "Updating…" : "Adding…"}</> : editingMember ? "Update Member" : "Add Member"}
                        </Button>
                      </div>
                    </div>
                  </form>
                </Form>
              </DialogContent>
            </Dialog>
          )}
        </div>
      </div>

      {/* Summary slips */}
      <section className="stagger grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard title="Total Members" color="sky" value={activeMembers.length} icon={Users} note={leftMembers.length > 0 ? `${leftMembers.length} left MSO` : undefined} />
        <StatCard title="Members with Loans" color="teal" value={loansLoading ? "—" : borrowers.length} icon={Banknote} note={loansLoading ? undefined : overdueCount > 0 ? `${overdueCount} overdue` : "None overdue"} />
        <StatCard title="Members' Savings" color="emerald" value={totalContributions.toLocaleString()} icon={PiggyBank} valueTone="success" note="Contributions and dividends" />
      </section>

      {/* Members / Left MSO, and the search. The search filters the cards below as you type; it has
          no dropdown of its own, so nothing covers the first card's buttons. */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Tabs value={list} onValueChange={(v) => { setList(v as "current" | "left"); setCurrentPage(1); }}>
          <TabsList>
            {/* The label in one span: the trigger is a flex box with a gap, which would otherwise
                space the counting number away from its brackets. */}
            <TabsTrigger value="current" className="figure"><span>Members (<CountUp value={activeMembers.length} />)</span></TabsTrigger>
            <TabsTrigger value="left" className="figure"><span>Left MSO (<CountUp value={leftMembers.length} />)</span></TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search members…" aria-label="Search members" className="pl-8" value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
          />
        </div>
      </div>

      {currentMembers.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border bg-card px-4 py-10 text-center text-body-md text-muted-foreground">
          {searchQuery
            ? "No members found matching your search."
            : list === "left"
              ? "No one has left MSO. When a member leaves, use Leaves MSO in their details: they are settled and listed here."
              : "No members yet. Add the first member to get started."}
        </p>
      ) : (
        <ul className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {currentMembers.map((member) => {
            const left = !!member.left_on;
            const owes = owing.get(member.id);
            return (
              // A plain sheet, with the member's own colour (the same in their details) on their initials.
              <li key={member.id} className={cn("flex flex-col gap-3 rounded-lg border border-border bg-card p-4 transition-colors duration-100", left ? "hover:border-foreground/30" : cn(toneClass(memberTone(member.id)), "hover:border-tone"))}>
                <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <Avatar className="h-11 w-11 shrink-0 rounded-sm border border-border">
                    <AvatarImage src={member.profile_picture || undefined} className="object-cover" />
                    <AvatarFallback className={cn("rounded-sm font-headline text-title-md", left ? "bg-muted text-muted-foreground" : "bg-tone-fill text-white")}>
                      {initials(member.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <h3 className="truncate text-title-md text-foreground" title={member.name}>{member.name}</h3>
                      {left && <Badge variant="muted" className="shrink-0">Left</Badge>}
                    </div>
                    {member.father_name && <p className="truncate text-body-sm text-muted-foreground" title={`s/o ${member.father_name}`}>s/o {member.father_name}</p>}
                    <p className="mt-1 text-body-sm text-muted-foreground">
                      {left && member.left_on
                        ? <>Left <span className="figure">{format(new Date(`${member.left_on.slice(0, 10)}T00:00`), settings.dateFormat)}</span></>
                        : <>Joined <span className="figure">{day(member.join_date)}</span></>}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button variant="outline" size="icon" className="h-7 w-7" title="View details" aria-label={`View ${member.name}`} onClick={() => handleViewDetails(member)}><Eye /></Button>
                  {isAdmin && (
                    <>
                      <Button variant="outline" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" title="Edit member" aria-label={`Edit ${member.name}`} onClick={() => handleEdit(member)}><Pencil /></Button>
                      {!left && (
                        <Button variant="outline" size="icon" className="h-7 w-7 text-muted-foreground hover:border-destructive/50 hover:bg-destructive-soft hover:text-destructive focus-visible:text-destructive" title="Delete member" aria-label={`Delete ${member.name}`} onClick={() => handleDeleteClick(member)}><Trash2 /></Button>
                      )}
                    </>
                  )}
                </div>
                </div>
                {!left && (
                  <div className="figure mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-2.5 text-body-sm text-muted-foreground">
                    <span>Savings <span className="font-semibold text-foreground">{member.total_budget.toLocaleString()}</span></span>
                    {owes && (
                      <span className="ml-auto flex items-center gap-1.5">
                        <span>Owes <span className={cn("font-semibold", owes.overdue || owes.defaulted > 0 ? "text-destructive" : "text-foreground")}>{(owes.active + owes.defaulted).toLocaleString()}</span></span>
                        {owes.defaulted > 0 ? <Badge variant="destructive">Defaulted</Badge> : owes.overdue && <Badge variant="destructive">Overdue</Badge>}
                      </span>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {totalPages > 1 && (
        <nav aria-label="Pages of members" className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <Button variant="outline" size="sm" className="gap-1 px-2" onClick={() => currentPage > 1 && setCurrentPage((p) => p - 1)} disabled={currentPage === 1}>
            <ChevronLeft className="!size-3" /> Previous
          </Button>
          <div className="flex items-center gap-3">
            <span className="figure text-body-sm text-muted-foreground" aria-live="polite">Page {currentPage} of {totalPages}</span>
            <div className="inline-flex overflow-hidden rounded-sm border border-border">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                <button
                  key={page}
                  type="button"
                  onClick={() => setCurrentPage(page)}
                  aria-label={`Page ${page}`}
                  aria-current={currentPage === page ? "page" : undefined}
                  className={cn(
                    "figure min-w-7 border-l border-border px-2 py-1 text-body-sm first:border-l-0 transition-colors duration-100",
                    currentPage === page ? "bg-tone-fill font-semibold text-white" : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {page}
                </button>
              ))}
            </div>
          </div>
          <Button variant="outline" size="sm" className="gap-1 px-2" onClick={() => currentPage < totalPages && setCurrentPage((p) => p + 1)} disabled={currentPage === totalPages}>
            Next <ChevronRight className="!size-3" />
          </Button>
        </nav>
      )}

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        {memberToDelete?.hasRecords ? (
          <AlertDialogContent className="max-w-md">
            <AlertDialogHeader>
              <AlertDialogTitle>{memberToDelete.name} can't be deleted</AlertDialogTitle>
              <AlertDialogDescription>
                {memberToDelete.name} has savings, loans or attendance on record, and deleting them would delete those records too. When a member leaves MSO, they are settled instead: open their details and use Leaves MSO. Their savings are paid out after their loans and charges, and they are listed under Left MSO.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Close</AlertDialogCancel><AlertDialogAction onClick={openLeaving}><Eye /> Open details</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        ) : memberToDelete?.fee ? (
          <AlertDialogContent className="max-w-md">
            <AlertDialogHeader>
              <AlertDialogTitle>{memberToDelete.name} can't be deleted here</AlertDialogTitle>
              <AlertDialogDescription>
                They paid a registration fee of <span className="figure">{settings.currency} {memberToDelete.fee.toLocaleString()}</span>, so deleting them would change the reserve fund and Total Savings. If they were added by mistake, find their registration fee in the Audit Log and press Undo: it removes the member and the fee together.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Close</AlertDialogCancel><AlertDialogAction onClick={() => navigate("/audit-log")}>Open Audit Log</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        ) : (
          <AlertDialogContent className="max-w-md">
            <AlertDialogHeader><AlertDialogTitle>Delete Member</AlertDialogTitle><AlertDialogDescription>
              Delete {memberToDelete?.name}? Nothing is recorded for them yet, so only the member's details are removed and no figures change. This can't be undone.
            </AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={handleDeleteConfirm} className={buttonVariants({ variant: "destructive" })}><Trash2 /> Delete</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>

      <MemberDetailsDialog
        memberId={selectedMemberId}
        open={detailsDialogOpen}
        onOpenChange={(o) => { setDetailsDialogOpen(o); if (!o) setSelectedMemberId(null); }}
        onChanged={() => { fetchMembers(); fetchLoans(); }}
      />

      <SendStatementsDialog open={statementsOpen} onOpenChange={setStatementsOpen} />
    </div>
  );
}
