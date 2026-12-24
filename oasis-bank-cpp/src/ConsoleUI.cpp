#include "ConsoleUI.h"

#include <algorithm>

namespace oasis {

std::string ConsoleIO::ask(const std::string& label) {
    out_ << label << ": " << std::flush;
    std::string line;
    if (!std::getline(in_, line)) { eof_ = true; return ""; }
    if (!line.empty() && line.back() == '\r') line.pop_back();
    return util::trim(line);
}

bool ConsoleIO::confirm(const std::string& question) {
    std::string a = util::toLower(ask(question + " (y/n)"));
    return a == "y" || a == "yes";
}

void ConsoleIO::println(const std::string& s) { out_ << s << '\n'; }

void ConsoleIO::heading(const std::string& title) {
    out_ << "\n=== " << title << " ===\n";
}

void ConsoleIO::table(const std::vector<std::string>& headers, const std::vector<std::vector<std::string>>& rows,
                      const std::string& emptyMsg) {
    if (rows.empty()) { out_ << "(" << emptyMsg << ")\n"; return; }
    std::vector<std::size_t> w(headers.size());
    for (std::size_t i = 0; i < headers.size(); ++i) w[i] = headers[i].size();
    for (const auto& r : rows)
        for (std::size_t i = 0; i < r.size() && i < w.size(); ++i) w[i] = std::max(w[i], r[i].size());
    auto line = [&](const std::vector<std::string>& cells) {
        for (std::size_t i = 0; i < w.size(); ++i) {
            std::string c = i < cells.size() ? cells[i] : "";
            out_ << c << std::string(w[i] - std::min(w[i], c.size()) + 2, ' ');
        }
        out_ << '\n';
    };
    line(headers);
    std::size_t total = 0;
    for (auto x : w) total += x + 2;
    out_ << std::string(total, '-') << '\n';
    for (const auto& r : rows) line(r);
}

void Menu::loop(const std::string& title, const std::vector<Item>& items, const std::string& zeroLabel) {
    for (;;) {
        io_.heading(title);
        for (std::size_t i = 0; i < items.size(); ++i) io_.println(std::to_string(i + 1) + ". " + items[i].label);
        io_.println("0. " + zeroLabel);
        std::string choice = io_.ask("Choose");
        if (io_.eof() || choice == "0") return;
        try {
            int n = validate::toInt(choice, "Choice");
            if (n < 1 || n > static_cast<int>(items.size())) throw ValidationError("Choice is invalid");
            beforeAction();
            items[static_cast<std::size_t>(n - 1)].action();
        } catch (const BankError& e) {
            io_.println(std::string("Error: ") + e.what());
        }
        if (finished() || io_.eof()) return;
    }
}


void PublicMenu::run() {
    loop("Public information", {
        {"Services", [this] {
             io_.println("- Savings and current accounts");
             io_.println("- Instant transfers between accounts");
             io_.println("- Personal loans (apply online, track the decision)");
             io_.println("- Printable account statements");
             io_.println("- Passwords hashed, limited sessions, full audit log");
         }},
        {"Loan calculator", [this] {
             const BankConfig& c = bank_.config();
             io_.println("Annual interest rate: " + std::to_string(static_cast<int>(c.loanAnnualRate * 100 + 0.5)) + "%");
             Cents amount = validate::parseAmount(io_.ask("Loan amount (EGP)"), "Amount", c.loanMax);
             if (amount < c.loanMin * 100) throw ValidationError("Minimum loan is " + validate::money(c.loanMin * 100) + " EGP");
             int months = validate::toInt(io_.ask("Months"), "Months");
             if (months < c.monthsMin || months > c.monthsMax) throw ValidationError("Months must be between 6 and 84");
             Cents pmt = Loan::monthlyPayment(amount, months, c.loanAnnualRate);
             io_.println("Monthly payment: " + validate::money(pmt) + " EGP");
             io_.println("Total repayment: " + validate::money(pmt * months) + " EGP");
         }},
        {"Branches", [this] {
             std::vector<std::vector<std::string>> rows;
             for (const auto& b : bank_.branches()) rows.push_back({b.name, b.city, b.address, b.phone, b.hours});
             io_.table({"Name", "City", "Address", "Phone", "Hours"}, rows);
         }},
        {"Contact us", [this] {
             std::string name = io_.ask("Name"), email = io_.ask("Email"), phone = io_.ask("Phone (optional)");
             std::string subject = io_.ask("Subject"), message = io_.ask("Message");
             bank_.submitContact(name, email, phone, subject, message);
             io_.println("Your message was sent, we will contact you soon.");
         }},
    });
}


void AuthenticatedMenu::beforeAction() {
    try {
        session_.touch();
    } catch (const AuthError&) {
        ended_ = true;
        throw;
    }
}

void AuthenticatedMenu::changePassword() {
    std::string current = io_.ask("Current password");
    std::string next = io_.ask("New password (8+ chars, letters and digits)");
    bank_.changePassword(user(), current, next);
    io_.println("Password changed.");
}

void AuthenticatedMenu::finish() {
    bank_.logout(user());
    ended_ = true;
    io_.println("Logged out.");
}

static std::string accRow0(const Account& a) { return std::to_string(a.id()); }

void CustomerMenu::run() {
    io_.println("\nWelcome, " + user().fullName());
    loop("Customer portal", {
        {"My accounts", [this] { showAccounts(); }},
        {"Account statement", [this] { showStatement(); }},
        {"Transfer money", [this] { doTransfer(); }},
        {"My loans", [this] { showLoans(); }},
        {"Apply for a loan", [this] { applyLoan(); }},
        {"Change password", [this] { changePassword(); }},
        {"Log out", [this] { finish(); }},
    });
    if (!ended_) bank_.logout(user());
}

void CustomerMenu::showAccounts() {
    auto accs = bank_.myAccounts(user());
    std::vector<std::vector<std::string>> rows;
    Cents total = 0;
    for (const Account* a : accs) {
        rows.push_back({accRow0(*a), a->number(), a->typeName(), accountStatusToString(a->status()), validate::money(a->balance())});
        total += a->balance();
    }
    io_.table({"ID", "Account number", "Type", "Status", "Balance (EGP)"}, rows, "No accounts yet, visit a branch to open one");
    if (!accs.empty()) io_.println("Total balance: " + validate::money(total) + " EGP");
}

void CustomerMenu::showStatement() {
    showAccounts();
    int id = validate::toInt(io_.ask("Account ID"), "Account ID");
    auto st = bank_.statement(user(), id);
    io_.println("\nStatement for " + st.first->typeName() + " account " + st.first->number() +
                "   Balance: " + validate::money(st.first->balance()) + " EGP");
    std::vector<std::vector<std::string>> rows;
    for (const Transaction* t : st.second)
        rows.push_back({util::prettyTime(t->createdAt()), txTypeLabel(t->type()),
                        std::string(t->isIncoming() ? "+" : "-") + validate::money(t->amount()),
                        validate::money(t->balanceAfter()), t->description(), t->counterparty()});
    io_.table({"Date (UTC)", "Type", "Amount", "Balance after", "Description", "Counterparty"}, rows, "No transactions");
}

void CustomerMenu::doTransfer() {
    showAccounts();
    int from = validate::toInt(io_.ask("From account ID"), "Account ID");
    std::string to = io_.ask("Beneficiary account number (12 digits)");
    std::string name = bank_.beneficiaryName(user(), to);
    std::string amount = io_.ask("Amount (EGP)");
    std::string desc = io_.ask("Description (optional)");
    io_.println("\nBeneficiary: " + name + " (" + to + ")");
    io_.println("Amount: " + validate::money(validate::parseAmount(amount, "Amount", bank_.config().transferLimit)) + " EGP");
    if (!io_.confirm("Confirm the transfer?")) { io_.println("Cancelled."); return; }
    Receipt r = bank_.transfer(user(), from, to, amount, desc);
    io_.println("\n--- Receipt ---");
    io_.println("Reference: " + std::to_string(r.reference));
    io_.println("From: " + r.fromAccount + "   To: " + r.toAccount + " (" + r.toName + ")");
    io_.println("Amount: " + validate::money(r.amount) + " EGP   New balance: " + validate::money(r.balance) + " EGP");
    io_.println("Date (UTC): " + util::prettyTime(r.createdAt));
}

void CustomerMenu::showLoans() {
    std::vector<std::vector<std::string>> rows;
    for (const Loan* l : bank_.myLoans(user()))
        rows.push_back({std::to_string(l->id()), validate::money(l->amount()), std::to_string(l->months()),
                        validate::money(l->monthlyPayment()), loanStatusLabel(l->status()), l->purpose(), l->decisionNote()});
    io_.table({"ID", "Amount", "Months", "Monthly", "Status", "Purpose", "Note"}, rows, "No loans");
}

void CustomerMenu::applyLoan() {
    const BankConfig& c = bank_.config();
    showAccounts();
    int acc = validate::toInt(io_.ask("Disbursement account ID"), "Account ID");
    std::string amount = io_.ask("Loan amount (EGP, " + validate::money(c.loanMin * 100) + " - " + validate::money(c.loanMax * 100) + ")");
    int months = validate::toInt(io_.ask("Months (" + std::to_string(c.monthsMin) + " - " + std::to_string(c.monthsMax) + ")"), "Months");
    std::string purpose = io_.ask("Purpose");
    Cents pmt = bank_.requestLoan(user(), acc, amount, months, purpose);
    io_.println("Request submitted. Estimated monthly payment: " + validate::money(pmt) + " EGP");
}


void StaffMenu::run() {
    io_.println("\nWelcome, " + user().fullName() + " (" + roleLabel(user().role()) + ")");
    std::vector<Item> items;
    items.push_back({"Dashboard", [this] { dashboard(); }});
    if (can(Permission::ManageCustomers)) {
        items.push_back({"List / search customers", [this] { listCustomers(); }});
        items.push_back({"New customer", [this] { newCustomer(); }});
        items.push_back({"Customer details", [this] { customerDetails(); }});
        items.push_back({"Edit customer", [this] { editCustomer(); }});
        items.push_back({"Open account for customer", [this] { openAccount(); }});
    }
    if (can(Permission::CashOperations)) {
        items.push_back({"Cash deposit", [this] { cash(TxType::Deposit); }});
        items.push_back({"Cash withdrawal", [this] { cash(TxType::Withdraw); }});
    }
    items.push_back({"Accounts", [this] { listAccounts(); }});
    items.push_back({"Transactions", [this] { listTransactions(); }});
    items.push_back({"Loans", [this] { listLoans(); }});
    if (can(Permission::DecideLoans)) items.push_back({"Approve / reject a loan", [this] { decideLoan(); }});
    if (can(Permission::FreezeAccounts)) items.push_back({"Freeze / close / activate account", [this] { accountStatus(); }});
    items.push_back({"Contact messages", [this] { messages(); }});
    if (can(Permission::ManageEmployees)) items.push_back({"Employees", [this] { employees(); }});
    if (can(Permission::ViewAudit)) items.push_back({"Audit log", [this] { auditLog(); }});
    items.push_back({"Change password", [this] { changePassword(); }});
    items.push_back({"Log out", [this] { finish(); }});
    loop("Staff panel", items);
    if (!ended_) bank_.logout(user());
}

void StaffMenu::dashboard() {
    BankStats s = bank_.stats(user());
    io_.println("Customers: " + std::to_string(s.customers) + "   Accounts: " + std::to_string(s.accounts) +
                "   Total deposits: " + validate::money(s.totalDeposits) + " EGP");
    io_.println("Pending loans: " + std::to_string(s.pendingLoans) + "   Unread messages: " + std::to_string(s.unreadMessages));
    io_.println("Today: " + std::to_string(s.todayCount) + " operations, volume " + validate::money(s.todayVolume) + " EGP");
    Cents mx = 1;
    for (const auto& d : s.daily) mx = std::max(mx, d.volume);
    io_.println("\nLast 7 days volume:");
    for (const auto& d : s.daily) {
        int bars = static_cast<int>(d.volume * 30 / mx);
        io_.println(d.date + " " + std::string(static_cast<std::size_t>(bars), '#') + " " + validate::money(d.volume));
    }
    std::vector<std::vector<std::string>> rows;
    for (const TxRow& r : bank_.transactions(user(), "", 8))
        rows.push_back({util::prettyTime(r.tx->createdAt()), r.accountNumber, r.customerName, txTypeLabel(r.tx->type()),
                        validate::money(r.tx->amount())});
    io_.println("\nLatest operations:");
    io_.table({"Date (UTC)", "Account", "Customer", "Type", "Amount"}, rows);
}

void StaffMenu::listCustomers() {
    std::vector<std::vector<std::string>> rows;
    for (const CustomerRow& r : bank_.customers(user(), io_.ask("Search (name / username / national ID / phone, blank = all)")))
        rows.push_back({std::to_string(r.user->id()), r.user->username(), r.user->fullName(), r.user->phone(),
                        std::to_string(r.accountsCount), validate::money(r.totalBalance), r.user->active() ? "yes" : "disabled"});
    io_.table({"ID", "Username", "Name", "Phone", "Accounts", "Total balance", "Active"}, rows, "No customers");
}

void StaffMenu::newCustomer() {
    NewUserData d;
    d.username = io_.ask("Username");
    d.password = io_.ask("Password (8+ chars, letters and digits)");
    d.fullName = io_.ask("Full name");
    d.nationalId = io_.ask("National ID (14 digits)");
    d.phone = io_.ask("Phone");
    d.email = io_.ask("Email (optional)");
    d.address = io_.ask("Address (optional)");
    int id = bank_.createCustomer(user(), d);
    io_.println("Customer created with ID " + std::to_string(id));
}

void StaffMenu::customerDetails() {
    int id = validate::toInt(io_.ask("Customer ID"), "Customer ID");
    const User& c = bank_.customer(user(), id);
    io_.println("Name: " + c.fullName() + "   Username: " + c.username() + "   Active: " + (c.active() ? "yes" : "no"));
    io_.println("National ID: " + c.nationalId() + "   Phone: " + c.phone() + "   Email: " + c.email());
    io_.println("Address: " + c.address() + "   Since: " + util::prettyTime(c.createdAt()));
    std::vector<std::vector<std::string>> rows;
    for (const Account* a : bank_.accountsOfCustomer(user(), id))
        rows.push_back({std::to_string(a->id()), a->number(), a->typeName(), accountStatusToString(a->status()), validate::money(a->balance())});
    io_.table({"ID", "Account number", "Type", "Status", "Balance"}, rows, "No accounts");
}

void StaffMenu::editCustomer() {
    int id = validate::toInt(io_.ask("Customer ID"), "Customer ID");
    const User& c = bank_.customer(user(), id);
    CustomerUpdate up;
    auto keep = [&](const std::string& label, const std::string& current) {
        std::string v = io_.ask(label + " [" + current + "]");
        return v.empty() ? current : v;
    };
    up.fullName = keep("Full name", c.fullName());
    up.phone = keep("Phone", c.phone());
    up.email = keep("Email", c.email());
    up.address = keep("Address", c.address());
    if (can(Permission::ResetCustomerAccess)) {
        std::string a = util::toLower(io_.ask("Active? (y/n, blank = unchanged)"));
        if (a == "y") up.active = true; else if (a == "n") up.active = false;
        std::string pw = io_.ask("New password (blank = unchanged)");
        if (!pw.empty()) up.newPassword = pw;
    }
    bank_.updateCustomer(user(), id, up);
    io_.println("Customer updated.");
}

void StaffMenu::openAccount() {
    int id = validate::toInt(io_.ask("Customer ID"), "Customer ID");
    std::string t = io_.ask("Type (1 = savings, 2 = current)");
    if (t != "1" && t != "2") throw ValidationError("Invalid account type");
    std::string init = io_.ask("Opening deposit (EGP, blank or 0 for none)");
    std::string number = bank_.openAccount(user(), id, t == "1" ? AccountType::Savings : AccountType::Current, init);
    io_.println("Account opened: " + number);
}

void StaffMenu::cash(TxType kind) {
    int id = validate::toInt(io_.ask("Account ID"), "Account ID");
    std::string amount = io_.ask("Amount (EGP)");
    std::string desc = io_.ask("Description (optional)");
    Cents balance = bank_.cashOperation(user(), id, kind, amount, desc);
    io_.println("Done. New balance: " + validate::money(balance) + " EGP");
}

void StaffMenu::listAccounts() {
    std::vector<std::vector<std::string>> rows;
    for (const AccountRow& r : bank_.accounts(user(), io_.ask("Search (account number / customer name, blank = all)")))
        rows.push_back({std::to_string(r.account->id()), r.account->number(), r.customerName, r.account->typeName(),
                        accountStatusToString(r.account->status()), validate::money(r.account->balance())});
    io_.table({"ID", "Account number", "Customer", "Type", "Status", "Balance"}, rows, "No accounts");
}

void StaffMenu::listTransactions() {
    std::vector<std::vector<std::string>> rows;
    for (const TxRow& r : bank_.transactions(user(), io_.ask("Account number (blank = all)"), 50))
        rows.push_back({std::to_string(r.tx->id()), util::prettyTime(r.tx->createdAt()), r.accountNumber, r.customerName,
                        txTypeLabel(r.tx->type()), std::string(r.tx->isIncoming() ? "+" : "-") + validate::money(r.tx->amount()),
                        r.tx->description()});
    io_.table({"Ref", "Date (UTC)", "Account", "Customer", "Type", "Amount", "Description"}, rows, "No transactions");
}

void StaffMenu::listLoans() {
    std::vector<std::vector<std::string>> rows;
    for (const Loan* l : bank_.loans(user(), io_.ask("Status filter (pending / approved / rejected, blank = all)")))
        rows.push_back({std::to_string(l->id()), bank_.customerName(l->customerId()), bank_.accountNumberOf(l->accountId()),
                        validate::money(l->amount()), std::to_string(l->months()), validate::money(l->monthlyPayment()),
                        loanStatusLabel(l->status()), l->purpose()});
    io_.table({"ID", "Customer", "Account", "Amount", "Months", "Monthly", "Status", "Purpose"}, rows, "No loans");
}

void StaffMenu::decideLoan() {
    int id = validate::toInt(io_.ask("Loan ID"), "Loan ID");
    std::string d = util::toLower(io_.ask("Decision (a = approve, r = reject)"));
    if (d != "a" && d != "r") throw ValidationError("Invalid decision");
    std::string note = io_.ask(d == "r" ? "Reason (required)" : "Note (optional)");
    bank_.decideLoan(user(), id, d == "a", note);
    io_.println(d == "a" ? "Loan approved and disbursed." : "Loan rejected.");
}

void StaffMenu::messages() {
    std::vector<std::vector<std::string>> rows;
    for (const ContactMessage* m : bank_.messages(user()))
        rows.push_back({std::to_string(m->id), m->isRead ? "read" : "NEW", util::prettyTime(m->createdAt), m->name, m->email, m->subject, m->message});
    io_.table({"ID", "State", "Date (UTC)", "Name", "Email", "Subject", "Message"}, rows, "No messages");
    std::string id = io_.ask("Message ID to mark as read (blank = none)");
    if (!id.empty()) { bank_.markMessageRead(user(), validate::toInt(id, "Message ID")); io_.println("Marked as read."); }
}

void StaffMenu::accountStatus() {
    int id = validate::toInt(io_.ask("Account ID"), "Account ID");
    std::string s = io_.ask("New status (1 = active, 2 = frozen, 3 = closed)");
    AccountStatus st;
    if (s == "1") st = AccountStatus::Active;
    else if (s == "2") st = AccountStatus::Frozen;
    else if (s == "3") st = AccountStatus::Closed;
    else throw ValidationError("Invalid status");
    if (st == AccountStatus::Closed && !io_.confirm("Closing is permanent. Continue?")) { io_.println("Cancelled."); return; }
    bank_.setAccountStatus(user(), id, st);
    io_.println("Account status updated.");
}

void StaffMenu::employees() {
    auto show = [this] {
        std::vector<std::vector<std::string>> rows;
        for (const User* u : bank_.employees(user()))
            rows.push_back({std::to_string(u->id()), u->username(), u->fullName(), roleLabel(u->role()), u->active() ? "yes" : "disabled"});
        io_.table({"ID", "Username", "Name", "Role", "Active"}, rows);
    };
    show();
    loop("Employees", {
        {"List", show},
        {"New employee", [this, show] {
             NewUserData d;
             std::string role = io_.ask("Role (1 = teller, 2 = admin)");
             if (role != "1" && role != "2") throw ValidationError("Invalid role");
             d.username = io_.ask("Username");
             d.password = io_.ask("Password (8+ chars, letters and digits)");
             d.fullName = io_.ask("Full name");
             d.nationalId = io_.ask("National ID (optional)");
             d.phone = io_.ask("Phone (optional)");
             d.email = io_.ask("Email (optional)");
             d.address = io_.ask("Address (optional)");
             int id = bank_.createEmployee(user(), role == "1" ? Role::Teller : Role::Admin, d);
             io_.println("Employee created with ID " + std::to_string(id));
         }},
        {"Enable / disable employee", [this] {
             int id = validate::toInt(io_.ask("Employee ID"), "Employee ID");
             std::string a = util::toLower(io_.ask("Active? (y/n)"));
             if (a != "y" && a != "n") throw ValidationError("Answer y or n");
             bank_.setEmployeeActive(user(), id, a == "y");
             io_.println("Updated.");
         }},
        {"Reset employee password", [this] {
             int id = validate::toInt(io_.ask("Employee ID"), "Employee ID");
             bank_.resetEmployeePassword(user(), id, io_.ask("New password"));
             io_.println("Password reset.");
         }},
    });
}

void StaffMenu::auditLog() {
    std::vector<std::vector<std::string>> rows;
    for (const AuditEntry* e : bank_.auditLog(user(), 50))
        rows.push_back({std::to_string(e->id), util::prettyTime(e->createdAt), e->username, e->action, e->details});
    io_.table({"#", "Date (UTC)", "User", "Action", "Details"}, rows, "Empty");
}


void MainMenu::run() {
    io_.println("\n" + bank_.config().bankName + "  (educational project, not a real bank)");
    PublicMenu publicMenu(bank_, io_);
    loop("Main menu", {
        {"Bank information (services, loan calculator, branches, contact)", [&] { publicMenu.run(); }},
        {"Customer login", [this] { customerLogin(); }},
        {"Staff login", [this] { staffLogin(); }},
    }, "Exit");
    io_.println("Goodbye.");
}

void MainMenu::customerLogin() {
    std::string u = io_.ask("Username");
    std::string p = io_.ask("Password");
    CustomerMenu menu(bank_, io_, bank_.login(u, p, Portal::Customer));
    menu.run();
}

void MainMenu::staffLogin() {
    std::string u = io_.ask("Username");
    std::string p = io_.ask("Password");
    StaffMenu menu(bank_, io_, bank_.login(u, p, Portal::Staff));
    menu.run();
}

}  
