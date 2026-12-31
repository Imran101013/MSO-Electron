// Dummy records for trying out every part of MSO (scripts/sample-data/seed.cjs loads them).
// Nothing here is real: names, phone numbers and amounts are made up.
//
// The story covers 2026 only. MSO kept paper registers until 31/12/2025 (the cut-over). Its balances
// on that day come in through the opening-balances Excel import, with the 2025 profit still to be
// shared. From January 2026 every monthly meeting is recorded in the app, up to November 2026, and the
// next two are scheduled. The July 2026 AGM is held, but the 2025 profit (from the registers'
// figures) is left for you to distribute on the Profit Distribution page. Add `distribute: true` to
// that meeting to have the seed share it out there instead.
//
// Members are referred to by a short key. Dates are yyyy-MM-dd.

const VILLAGE = 'Village Mogh, Tehsil & District Lower Chitral';

const CUTOVER = '2025-12-31';
/** When the opening balances are imported: the week before the first meeting kept in the app. */
const importedOn = '2026-01-04';

// ── Opening balances (the Excel import) ──────────────────────────────────────

/** Members in the paper registers at the cut-over. `absences`: meetings marked absent in 2025. */
const openingMembers = [
  { key: 'rehman', name: 'Abdul Rehman', fatherName: 'Ghulam Rasool', phone: '03001234501', address: VILLAGE, joinDate: '2008-03-16', savings: 375278, absences: 0 },
  { key: 'aliMajeed', name: 'Muhammad Ali', fatherName: 'Abdul Majeed', phone: '+923451234502', address: VILLAGE, joinDate: '2008-03-16', savings: 368255, absences: 0 },
  { key: 'aliNoor', name: 'Muhammad Ali', fatherName: 'Noor Ahmed', phone: '03151234503', address: 'Ayun, Tehsil & District Lower Chitral', joinDate: '2012-07-08', savings: 228796, absences: 0 },
  { key: 'khalid', name: 'Khalid Mehmood', fatherName: 'Bashir Ahmed', phone: '03331234504', address: VILLAGE, joinDate: '2008-03-16', savings: 381030, absences: 0 },
  { key: 'tariq', name: 'Tariq Mehmood', fatherName: 'Allah Ditta', phone: '03001234505', address: VILLAGE, joinDate: '2009-01-11', savings: 288187, absences: 0 },
  { key: 'usman', name: 'Usman Ghani', fatherName: 'Fazal Karim', phone: '03461234506', address: VILLAGE, joinDate: '2010-05-09', savings: 266077, absences: 1 },
  { key: 'imran', name: 'Imran Haider', fatherName: 'Mumtaz Hussain', phone: '03121234507', address: 'Chitral Town, District Lower Chitral', joinDate: '2011-02-13', savings: 243383, absences: 0 },
  { key: 'naveed', name: 'Naveed Akhtar', fatherName: 'Muhammad Akhtar', phone: '03011234508', address: VILLAGE, joinDate: '2011-09-11', savings: 251729, absences: 0 },
  { key: 'shahid', name: 'Shahid Iqbal', fatherName: 'Iqbal Hussain', phone: '03341234509', address: VILLAGE, joinDate: '2013-04-14', savings: 206915, absences: 0 },
  // No phone number: sharing to this member on WhatsApp has to fall back to picking the chat.
  { key: 'zafar', name: 'Zafar Iqbal', fatherName: 'Muhammad Iqbal', phone: '', address: VILLAGE, joinDate: '2014-01-12', savings: 174600, absences: 1 },
  { key: 'asif', name: 'Asif Nawaz', fatherName: 'Rab Nawaz', phone: '03051234511', address: VILLAGE, joinDate: '2015-06-14', savings: 181908, absences: 0 },
  { key: 'faisal', name: 'Faisal Shahzad', fatherName: 'Shahzad Ahmed', phone: '03211234512', address: 'Ayun, Tehsil & District Lower Chitral', joinDate: '2016-03-13', savings: 142029, absences: 1 },
  { key: 'kamran', name: 'Kamran Yousaf', fatherName: 'Muhammad Yousaf', phone: '03061234513', address: VILLAGE, joinDate: '2017-08-13', savings: 128213, absences: 0 },
  { key: 'bilal', name: 'Bilal Ahmed', fatherName: 'Mushtaq Ahmed', phone: '03141234514', address: VILLAGE, joinDate: '2018-02-11', savings: 114188, absences: 4 },
  { key: 'hamza', name: 'Hamza Rasheed', fatherName: 'Abdul Rasheed', phone: '03351234515', address: VILLAGE, joinDate: '2019-10-13', savings: 97475, absences: 0 },
  { key: 'waqas', name: 'Waqas Anwar', fatherName: 'Anwar ul Haq', phone: '03071234516', address: VILLAGE, joinDate: '2021-01-10', savings: 65512, absences: 1 },
  { key: 'junaid', name: 'Junaid Akram', fatherName: 'Muhammad Akram', phone: '03171234517', address: 'Chitral Town, District Lower Chitral', joinDate: '2022-05-08', savings: 52654, absences: 1 },
  { key: 'sohail', name: 'Sohail Abbas', fatherName: 'Ghulam Abbas', phone: '03081234518', address: VILLAGE, joinDate: '2024-11-10', savings: 27126, absences: 0 },
  { key: 'danish', name: 'Danish Kamal', fatherName: 'Kamal ud Din', phone: '03191234520', address: VILLAGE, joinDate: '2025-03-09', savings: 30000, absences: 0 },
  // Joined late in 2025 with a small balance and missed two meetings: his absence charges at the
  // 2025 AGM are more than his dividend, so his savings go down that day.
  { key: 'rizwan', name: 'Rizwan Saeed', fatherName: 'Saeed Akhtar', phone: '03091234521', address: VILLAGE, joinDate: '2025-10-12', savings: 1000, absences: 2 },
  // Admitted in November 2025 and missed the December meeting, so nothing saved at the cut-over: no
  // share of the 2025 profit, so no absence charge either.
  { key: 'adeel', name: 'Adeel Raza', fatherName: 'Raza Hussain', phone: '03181234519', address: VILLAGE, joinDate: '2025-11-09', savings: 0, absences: 1 },
];

/** Monthly contributions missed at the last meetings in the registers, brought at the first meeting attended in the app. */
const openingArrears = { waqas: 1, rizwan: 2, adeel: 1 };

/** The interest rate (%) the registers charged: used for the interest written in the opening-balances file. */
const REGISTER_INTEREST_RATE = 10;

/**
 * Loans still owing at the cut-over (amounts in PKR, as written in the registers). Their interest is
 * worked out at REGISTER_INTEREST_RATE. The import gives them a duration of one year.
 * `defaultedOn`: marked defaulted in the app that day (Loans -> View).
 */
const openingLoans = [
  // Large loan, overdue since 10/11/2025 (one penalty by the cut-over); part repaid in the app, with
  // penalties still being added.
  { key: 'OL-tariq', member: 'tariq', loanDate: '2024-11-10', amount: 200000, repaid: 100000, penalties: 500, defaulted: 'No', note: 'Late since 10/11/2025' },
  // Written off by the committee before the cut-over: no penalties are added after it.
  { key: 'OL-faisal', member: 'faisal', loanDate: '2022-06-12', amount: 80000, repaid: 20000, penalties: 6000, defaulted: 'Yes', note: 'Written off at the Nov 2024 meeting' },
  // Due 12/01/2026; cleared late in April 2026, penalties included.
  { key: 'OL-naveed', member: 'naveed', loanDate: '2025-01-12', amount: 45000, repaid: 30000, penalties: 0, defaulted: 'No', note: 'Register 4, page 12' },
  // Cleared in March 2026, before its due date.
  { key: 'OL-danish', member: 'danish', loanDate: '2025-04-13', amount: 30000, repaid: 20000, penalties: 0, defaulted: 'No', note: '' },
  // Due 08/06/2026; cleared late in October 2026, penalties included.
  { key: 'OL-imran', member: 'imran', loanDate: '2025-06-08', amount: 100000, repaid: 50000, penalties: 0, defaulted: 'No', note: 'Cheque; bank charge PKR 250' },
  // Overdue from 10/08/2026, then marked defaulted by the committee: no penalties after that.
  { key: 'OL-hamza', member: 'hamza', loanDate: '2025-08-10', amount: 40000, repaid: 5000, penalties: 0, defaulted: 'No', note: '', defaultedOn: '2026-09-13' },
  // Due 12/10/2026 with a little still owing: overdue, with a late penalty from 12/11/2026.
  { key: 'OL-junaid', member: 'junaid', loanDate: '2025-10-12', amount: 25000, repaid: 0, penalties: 0, defaulted: 'No', note: '' },
  // Shahid Iqbal's, set off against his savings when he leaves on 08/03/2026.
  { key: 'OL-shahid', member: 'shahid', loanDate: '2025-12-14', amount: 30000, repaid: 0, penalties: 0, defaulted: 'No', note: '' },
];

/** The reserve fund on 31/12/2025. */
const openingReserve = 149095;

/**
 * The 2025 profit, still to be shared at the July 2026 AGM ("Profit not yet shared" sheet): the bank
 * profit credited in 2025 (January-June; July-December was credited in January 2026 and is recorded
 * at that meeting), and the interest and penalties collected on loans repaid in full in 2025. The
 * interest is worked out from the amount lent on those loans, at REGISTER_INTEREST_RATE.
 */
const openingProfit = { bankProfit: 58750, lentOnLoansRepaid: 265000, penalties: 2000 };

// ── Records kept in the app from January 2026 ────────────────────────────────

/** Monthly contribution each member usually brings (PKR). */
const monthly = {
  rehman: 10000, aliMajeed: 10000, aliNoor: 5000, khalid: 10000, tariq: 5000, usman: 5000, imran: 5000,
  naveed: 5000, shahid: 5000, zafar: 3000, asif: 5000, faisal: 3000, kamran: 3000, bilal: 3000, hamza: 3000,
  waqas: 2000, junaid: 2000, sohail: 2000, adeel: 2000, danish: 3000, rizwan: 1000, ehsan: 2000, noman: 2000,
  sajjad: 2000, fahad: 2000,
};

/** Members who join in the app (added on the Members page the day they join; they are marked at the
 * meetings held from then on). */
const newMembers = [
  { key: 'ehsan', name: 'Ehsan Ullah', father_name: 'Hafeez Ullah', phone: '+923361234522', cnic: '15202-1234522-5', address: 'Ayun, Tehsil & District Lower Chitral', dob: '1988-11-03', join_date: '2026-02-08', photo: true },
  // Joined in 2026: no savings on 31/12/2025, so no share of the 2025 profit.
  { key: 'noman', name: 'Noman Tariq', father_name: 'Tariq Javed', phone: '03111234523', cnic: '', address: VILLAGE, dob: null, join_date: '2026-08-09', photo: false },
  // Joins between meetings; his first meeting is October 2026.
  { key: 'sajjad', name: 'Sajjad Hussain', father_name: 'Altaf Hussain', phone: '03241234524', cnic: '15201-1234524-7', address: VILLAGE, dob: '2003-05-30', join_date: '2026-10-04', photo: false },
  // Joined after the last meeting: no records yet (safe to try deleting a member with).
  { key: 'fahad', name: 'Fahad Mustafa', father_name: 'Ghulam Mustafa', phone: '03251234525', cnic: '', address: 'Ayun, Tehsil & District Lower Chitral', dob: '1999-08-17', join_date: '2026-11-22', photo: false },
];

/** Details filled in later for members brought in by the import (edited on the Members page). */
const memberUpdates = [
  { key: 'rehman', dob: '1961-04-02', cnic: '15201-1234501-1', photo: true },
  { key: 'aliMajeed', dob: '1965-09-15', cnic: '', photo: true },
  { key: 'khalid', dob: '1968-01-27', cnic: '15201-1234504-9', photo: false },
  { key: 'imran', dob: '1979-12-05', cnic: '15201-1234507-3', photo: true },
  { key: 'junaid', dob: '1997-07-19', cnic: '', photo: true },
  { key: 'danish', dob: '1994-06-21', cnic: '15201-1234520-3', photo: true },
  { key: 'rizwan', dob: '2001-02-14', cnic: '', photo: false },
];

const VENUES = {
  hall: 'Community hall, Village Mogh',
  masjid: 'Jamia Masjid committee room, Mogh',
  rehman: "Abdul Rehman's house, Mogh",
};

/**
 * One row per monthly meeting (second Sunday). `absent` / `leave` / `out` (out of station) list
 * member keys; everyone else present. A member out of station sends their contribution unless they
 * are also in `outUnpaid`. A member who misses a meeting's contribution (absent, or out and sent
 * nothing) brings it at the next one they attend. `bankProfit` and `bankCharges` (the bank's yearly
 * SMS alert charge and cheque-book charges, which come off the year's profit) are entered with the
 * meeting, as in Add New Meeting.
 */
const meetings = [
  { date: '2026-01-11', time: '15:00', venue: 'hall', absent: [], leave: ['danish'],
    agenda: 'First meeting kept in the app; monthly contributions; bank profit for 2025; loan for Muhammad Ali (s/o Noor Ahmed)',
    decisions: 'Opening balances from the paper registers (31/12/2025) were read out and accepted. From today every meeting is recorded in the app. The bank credited the July-December 2025 profit on 05/01/2026; it is counted with the 2025 profit. The bank took its yearly SMS alert charge for 2025 the same day; it comes off the 2025 profit. Loan of PKR 75,000 approved for Muhammad Ali (s/o Noor Ahmed), bank charge PKR 200.',
    bankProfit: { amount: 63400, creditedOn: '2026-01-05', profitYear: 2025 },
    bankCharges: [{ kind: 'sms', amount: 1200, chargedOn: '2026-01-05', profitYear: 2025 }] },
  { date: '2026-02-08', time: '15:00', venue: 'hall', absent: ['tariq', 'shahid'], leave: [], out: ['imran'], outUnpaid: ['imran'],
    agenda: 'Monthly contributions; new member; donation; loan for Asif Nawaz',
    decisions: 'Ehsan Ullah (s/o Hafeez Ullah) admitted as a member. Donation of PKR 10,000 received for the reserve fund. Loan of PKR 25,000 approved for Asif Nawaz, at 10% for 6 months.' },
  { date: '2026-03-08', time: '15:00', venue: 'masjid', absent: ['bilal'], leave: ['asif'],
    agenda: 'Monthly contributions; loan repayments; Shahid Iqbal leaves MSO',
    decisions: 'Danish Kamal repaid his loan in full. Tariq Mehmood paid PKR 30,000 towards his overdue loan. Shahid Iqbal is moving to Peshawar and leaves MSO: his savings are paid out by cheque after his 2026 absence charge and his loan, and his share of the 2025 profit is paid after the AGM. A new cheque book was ordered; the bank took its charge on 02/03/2026.',
    bankCharges: [{ kind: 'cheque_book', amount: 750, chargedOn: '2026-03-02', profitYear: 2026 }] },
  { date: '2026-04-12', time: '15:00', venue: 'hall', absent: ['hamza'], leave: [],
    agenda: 'Monthly contributions; help from the reserve fund; loan for Rizwan Saeed',
    decisions: "PKR 12,000 paid from the reserve fund for funeral arrangements. Naveed Akhtar cleared his late loan with two months' penalties. Loan of PKR 20,000 approved for Rizwan Saeed, at 10% for 6 months." },
  { date: '2026-05-10', time: '15:00', venue: 'hall', absent: [], leave: ['adeel'], out: ['junaid'],
    agenda: 'Monthly contributions; loan for Kamran Yousaf; repair of the water channel',
    decisions: 'Loan of PKR 20,000 approved for Kamran Yousaf, at 8% for 6 months. PKR 60,000 paid from the reserve fund by cheque (bank charge PKR 200) to repair the village water channel after the spring floods.' },
  { date: '2026-06-14', time: '15:00', venue: 'hall', absent: ['hamza'], leave: ['zafar'],
    agenda: 'Monthly contributions; loan for Muhammad Ali (s/o Abdul Majeed)',
    decisions: 'Loan of PKR 50,000 approved for Muhammad Ali (s/o Abdul Majeed), at 12% for 18 months; at the limit, so no bank charge.' },
  { date: '2026-07-12', time: '10:30', venue: 'rehman', absent: [], leave: ['ehsan'],
    agenda: 'Annual General Meeting: accounts for 2025 and sharing of the 2025 profit',
    decisions: 'Accounts for 2025, from the paper registers, presented. Bank profit for January-June 2026 noted. Asif Nawaz repaid his loan in full, before its due date.',
    bankProfit: { amount: 71200, creditedOn: '2026-06-30', profitYear: 2026 } },
  { date: '2026-08-09', time: '15:00', venue: 'hall', absent: ['hamza'], leave: [],
    agenda: 'Monthly contributions; new member',
    decisions: 'Noman Tariq (s/o Tariq Javed) admitted as a member.' },
  { date: '2026-09-13', time: '15:00', venue: 'masjid', absent: ['hamza', 'rizwan'], leave: ['faisal'],
    agenda: "Monthly contributions; Hamza Rasheed's unpaid loan; loan for Abdul Rehman",
    decisions: "Hamza Rasheed's loan marked defaulted by the committee; no more penalties after today. Loan of PKR 150,000 approved for Abdul Rehman, at 10% for 24 months (bank charge to be entered from the statement). Abdul Rehman gave PKR 5,000 to the reserve fund." },
  { date: '2026-10-11', time: '15:00', venue: 'hall', absent: ['hamza', 'waqas'], leave: ['danish'], out: ['ehsan'],
    agenda: 'Monthly contributions; new member; loan for Zafar Iqbal',
    decisions: "Sajjad Hussain (s/o Altaf Hussain), admitted on 04/10/2026, attended his first meeting. Imran Haider cleared his late loan, penalties included. Loan of PKR 30,000 approved for Zafar Iqbal, at 10% for 6 months. Bank charge of PKR 300 on Abdul Rehman's loan cheque entered from the statement." },
  { date: '2026-11-08', time: '15:00', venue: 'masjid', absent: ['bilal', 'hamza'], leave: ['sajjad'], out: ['imran'],
    agenda: 'Monthly contributions; loan for Waqas Anwar; winter help from the reserve fund; Rizwan Saeed leaves MSO',
    decisions: "Kamran Yousaf repaid his loan in full, before its due date. Tariq Mehmood paid PKR 10,000 towards his overdue loan. Loan of PKR 80,000 approved for Waqas Anwar, at 10% for 12 months (cheque; bank charge to be entered from the statement). PKR 18,000 paid from the reserve fund for winter clothes for the village orphans. Rizwan Saeed leaves MSO: his savings are set off against his loan, and the committee agreed he repays the rest later." },
];

/** Meetings scheduled but not yet held. */
const upcoming = [
  { date: '2026-12-13', time: '15:00', venue: VENUES.hall },
  { date: '2027-01-10', time: '15:00', venue: VENUES.masjid },
];

/**
 * Loans issued in the app, on the Loans page, each with the interest rate (%) and duration (months)
 * agreed for it. `pay`: repayments as [date, amount]; amount 'rest' clears whatever is owed that day
 * (penalties included). `bankChargeLater` is entered afterwards from the bank statement
 * (Loans -> View -> Bank charge). `documentationFee` is paid when the loan is issued, into the reserve fund.
 */
const appLoans = [
  // Due 11/01/2027: falls due next month.
  { key: 'A-aliNoor', member: 'aliNoor', date: '2026-01-11', amount: 75000, rate: 10, months: 12, bankCharge: 200, pay: [['2026-04-12', 15000], ['2026-07-12', 15000], ['2026-09-13', 10000], ['2026-11-08', 10000]] },
  // Repaid a month before its due date (08/08/2026).
  { key: 'A-asif', member: 'asif', date: '2026-02-08', amount: 25000, rate: 10, months: 6, pay: [['2026-05-10', 10000], ['2026-07-12', 'rest']] },
  // Rizwan Saeed's: more than his savings when he leaves on 08/11/2026, so the rest stays owing (overdue since 12/10/2026).
  { key: 'A-rizwan', member: 'rizwan', date: '2026-04-12', amount: 20000, rate: 10, months: 6, pay: [['2026-06-14', 2000]] },
  // Repaid two days before its due date (10/11/2026).
  { key: 'A-kamran', member: 'kamran', date: '2026-05-10', amount: 20000, rate: 8, months: 6, pay: [['2026-08-09', 5000], ['2026-11-08', 'rest']] },
  { key: 'A-aliMajeed', member: 'aliMajeed', date: '2026-06-14', amount: 50000, rate: 12, months: 18, pay: [['2026-10-11', 10000]] },
  { key: 'A-rehman', member: 'rehman', date: '2026-09-13', amount: 150000, rate: 10, months: 24, bankChargeLater: { on: '2026-10-11', amount: 300 }, pay: [['2026-11-08', 10000]] },
  { key: 'A-zafar', member: 'zafar', date: '2026-10-11', amount: 30000, rate: 10, months: 6, pay: [['2026-11-08', 5000]] },
  // Above the bank-charge limit, with the charge not entered yet: try Loans -> View -> Bank charge.
  { key: 'A-waqas', member: 'waqas', date: '2026-11-08', amount: 80000, rate: 10, months: 12, documentationFee: 500, pay: [] },
];

/** Repayments in the app on loans brought in from the registers. */
const openingLoanPayments = {
  'OL-tariq': [['2026-03-08', 30000], ['2026-05-10', 20000], ['2026-08-09', 15000], ['2026-11-08', 10000]],
  'OL-naveed': [['2026-04-12', 'rest']],
  'OL-danish': [['2026-03-08', 'rest']],
  'OL-imran': [['2026-03-08', 20000], ['2026-06-14', 10000], ['2026-08-09', 5000], ['2026-09-13', 5000], ['2026-10-11', 'rest']],
  'OL-hamza': [['2026-02-08', 5000]],
  'OL-junaid': [['2026-01-11', 5000], ['2026-04-12', 5000], ['2026-07-12', 5000], ['2026-09-13', 5000], ['2026-10-11', 5000]],
  'OL-shahid': [['2026-01-11', 5000]],
};

/** Reserve fund entries made on the Reserve page. */
const reserve = [
  { date: '2026-02-08', transaction_type: 'donation', amount: 10000, donor_name: 'A well-wisher', notes: 'Did not want to be named' },
  { date: '2026-04-12', transaction_type: 'expense', amount: 12000, donor_name: 'Family of the late Sher Wali', notes: 'Funeral arrangements' },
  { date: '2026-05-10', transaction_type: 'expense', amount: 60000, bank_charge: 200, donor_name: 'Village water channel committee', notes: 'Repair of the water channel after the spring floods' },
  { date: '2026-09-13', transaction_type: 'donation', amount: 5000, donor_name: 'Abdul Rehman', notes: 'Member donation' },
  { date: '2026-11-08', transaction_type: 'expense', amount: 18000, donor_name: 'Village orphans committee', notes: 'Winter clothes for the village orphans' },
];

/**
 * Members who leave MSO (Members -> View -> Leaves MSO), after the meeting on `date`: their absence
 * charges for the year so far and their loans are taken from their savings, and the rest is paid
 * out by cheque, less the bank's charge on it when it is above the limit in Settings. `shortfall`:
 * the committee's decision when their loans are more than their savings. Their share of the 2025
 * profit is credited when it is distributed, and paid with Settle balance.
 */
const leavers = [
  { member: 'shahid', date: '2026-03-08', bankCharge: 300, chequeNo: '4410023', notes: 'Moving to Peshawar for work.' },
  { member: 'rizwan', date: '2026-11-08', shortfall: 'owing', notes: 'Leaving the village. The committee agreed he repays the rest of his loan from Peshawar.' },
];

/** Corrections made after the fact, so the Audit Log has updates and deletions, not only additions. */
const corrections = {
  // Zafar Iqbal asked the committee for leave and sent his contribution on 14/06/2026, but was
  // marked present when the meeting was entered; it is put right afterwards (Meeting details -> Edit).
  attendance: { meeting: '2026-06-14', member: 'zafar', recordedAs: 'present' },
  // The July 2026 bank profit typed in again at the August meeting by mistake, then removed.
  duplicateBankProfit: { meeting: '2026-08-09', amount: 71200, creditedOn: '2026-06-30', profitYear: 2026 },
};

module.exports = {
  CUTOVER, importedOn, VENUES, openingMembers, openingArrears, REGISTER_INTEREST_RATE, openingLoans, openingReserve, openingProfit,
  monthly, newMembers, memberUpdates, meetings, upcoming, appLoans, openingLoanPayments, reserve, leavers, corrections,
};
