#include "Bank.h"

#include <algorithm>
#include <filesystem>
#include <fstream>
#include <sstream>

#include "Password.h"

namespace fs = std::filesystem;

namespace oasis {


void Session::touch(std::time_t now) {
    if (now - last_ > ttl_) throw AuthError("Session expired, please log in again");
    last_ = now;
}

Bank::Bank(std::string dataFile, BankConfig config)
    : file_(std::move(dataFile)), cfg_(std::move(config)), rng_(std::random_device{}()) {
    dummyHash_ = PasswordHasher::hash("dummy-password-for-timing");
}

User* Bank::findUser(int id) const {
    for (const auto& u : users_) if (u->id() == id) return u.get();
    return nullptr;
}

User* Bank::findUsername(const std::string& username) const {
    std::string key = util::toLower(username);
    for (const auto& u : users_) if (util::toLower(u->username()) == key) return u.get();
    return nullptr;
}

Account* Bank::findAccount(int id) const {
    for (const auto& a : accounts_) if (a->id() == id) return a.get();
    return nullptr;
}

Account* Bank::findAccountNumber(const std::string& number) const {
    for (const auto& a : accounts_) if (a->number() == number) return a.get();
    return nullptr;
}

User& Bank::require(const User& actor, Permission p) const {
    User* u = findUser(actor.id());
    if (!u || !u->active()) throw AuthError("Session ended, please log in again");
    if (!u->can(p)) throw PermissionError();
    return *u;
}

std::string Bank::customerName(int customerId) const {
    const User* u = findUser(customerId);
    return u ? u->fullName() : "";
}

std::string Bank::accountNumberOf(int accountId) const {
    const Account* a = findAccount(accountId);
    return a ? a->number() : "";
}

int Bank::nextTxId() const {
    int m = 0;
    for (const auto& t : txs_) m = std::max(m, t.id());
    return m + 1;
}

void Bank::audit(const User* actor, const std::string& action, const std::string& details) {
    AuditEntry e;
    int m = 0;
    for (const auto& x : audit_) m = std::max(m, x.id);
    e.id = m + 1;
    e.userId = actor ? actor->id() : 0;
    e.username = actor ? actor->username() : "";
    e.action = action;
    e.details = details;
    e.createdAt = util::isoNow();
    audit_.push_back(std::move(e));
}

std::string Bank::newAccountNumber() {
    std::uniform_int_distribution<long long> dist(0, 9'999'999'999LL);
    for (;;) {
        std::string digits = std::to_string(dist(rng_));
        std::string number = "10" + std::string(10 - digits.size(), '0') + digits;
        if (!findAccountNumber(number)) return number;
    }
}

int Bank::insertUser(Role role, UserData data) {
    int m = 0;
    for (const auto& u : users_) m = std::max(m, u->id());
    data.id = m + 1;
    users_.push_back(makeUser(role, std::move(data)));
    return users_.back()->id();
}

Account& Bank::insertAccount(int customerId, AccountType type, Cents balance, const std::string& at) {
    int m = 0;
    for (const auto& a : accounts_) m = std::max(m, a->id());
    accounts_.push_back(makeAccount(type, m + 1, newAccountNumber(), customerId, balance,
                                    AccountStatus::Active, at.empty() ? util::isoNow() : at));
    return *accounts_.back();
}


std::pair<Cents, int> Bank::applyTx(Account& acc, TxType type, Cents amount, const std::string& description,
                                    const std::string& counterparty, int createdBy, const std::string& at) {
    bool incoming = (type == TxType::Deposit || type == TxType::TransferIn);
    if (incoming) acc.credit(amount); else acc.debit(amount);   
    int id = nextTxId();
    txs_.emplace_back(id, acc.id(), type, amount, acc.balance(), counterparty, description, createdBy,
                      at.empty() ? util::isoNow() : at);
    return {acc.balance(), id};
}

void Bank::save() const {
    std::string tmp = file_ + ".tmp";
    {
        std::ofstream out(tmp, std::ios::binary | std::ios::trunc);
        if (!out) throw BankError("Cannot write data file: " + tmp);
        auto row = [&](std::initializer_list<std::string> fields) {
            std::vector<std::string> esc;
            for (const auto& f : fields) esc.push_back(util::escapeField(f));
            out << util::join(esc, '\t') << '\n';
        };
        out << "OASIS1\n";
        for (const auto& u : users_)
            row({"U", std::to_string(u->id()), u->username(), u->passwordHash(), roleToString(u->role()), u->fullName(),
                 u->nationalId(), u->phone(), u->email(), u->address(), u->active() ? "1" : "0", u->createdAt()});
        for (const auto& a : accounts_)
            row({"A", std::to_string(a->id()), a->number(), std::to_string(a->customerId()),
                 accountTypeToString(a->type()), std::to_string(a->balance()), accountStatusToString(a->status()),
                 a->createdAt()});
        for (const auto& t : txs_)
            row({"T", std::to_string(t.id()), std::to_string(t.accountId()), txTypeToString(t.type()),
                 std::to_string(t.amount()), std::to_string(t.balanceAfter()), t.counterparty(), t.description(),
                 std::to_string(t.createdBy()), t.createdAt()});
        for (const auto& l : loans_)
            row({"L", std::to_string(l.id()), std::to_string(l.customerId()), std::to_string(l.accountId()),
                 std::to_string(l.amount()), std::to_string(l.months()), std::to_string(l.annualRate()),
                 std::to_string(l.monthlyPayment()), l.purpose(), loanStatusToString(l.status()),
                 std::to_string(l.decidedBy()), l.decisionNote(), l.createdAt(), l.decidedAt()});
        for (const auto& m : messages_)
            row({"M", std::to_string(m.id), m.name, m.email, m.phone, m.subject, m.message, m.isRead ? "1" : "0",
                 m.createdAt});
        for (const auto& b : branches_)
            row({"B", std::to_string(b.id), b.name, b.city, b.address, b.phone, b.hours});
        for (const auto& g : audit_)
            row({"G", std::to_string(g.id), std::to_string(g.userId), g.username, g.action, g.details, g.createdAt});
        out.flush();
        if (!out) throw BankError("Failed while writing data file");
    }
    std::error_code ec;
    fs::rename(tmp, file_, ec);
    if (ec) {                                   
        fs::remove(file_, ec);
        fs::rename(tmp, file_, ec);
        if (ec) throw BankError("Cannot replace data file: " + ec.message());
    }
}

void Bank::load() {
    users_.clear(); accounts_.clear(); txs_.clear(); loans_.clear();
    messages_.clear(); branches_.clear(); audit_.clear();
    if (!fs::exists(file_)) { seed(); save(); return; }

    std::ifstream in(file_, std::ios::binary);
    std::string line;
    if (!std::getline(in, line) || util::trim(line) != "OASIS1") throw BankError("Unrecognized data file: " + file_);
    int lineNo = 1;
    while (std::getline(in, line)) {
        ++lineNo;
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (line.empty()) continue;
        std::vector<std::string> f;
        for (const auto& raw : util::split(line, '\t')) f.push_back(util::unescapeField(raw));
        auto need = [&](std::size_t n) { if (f.size() != n) throw BankError("Corrupt data file"); };
        try {
            const std::string& tag = f[0];
            if (tag == "U") {
                need(12);
                UserData d;
                d.id = std::stoi(f[1]); d.username = f[2]; d.passwordHash = f[3]; d.fullName = f[5];
                d.nationalId = f[6]; d.phone = f[7]; d.email = f[8]; d.address = f[9];
                d.active = f[10] == "1"; d.createdAt = f[11];
                users_.push_back(makeUser(roleFromString(f[4]), std::move(d)));
            } else if (tag == "A") {
                need(8);
                accounts_.push_back(makeAccount(accountTypeFromString(f[4]), std::stoi(f[1]), f[2], std::stoi(f[3]),
                                                std::stoll(f[5]), accountStatusFromString(f[6]), f[7]));
            } else if (tag == "T") {
                need(10);
                txs_.emplace_back(std::stoi(f[1]), std::stoi(f[2]), txTypeFromString(f[3]), std::stoll(f[4]),
                                  std::stoll(f[5]), f[6], f[7], std::stoi(f[8]), f[9]);
            } else if (tag == "L") {
                need(14);
                loans_.emplace_back(std::stoi(f[1]), std::stoi(f[2]), std::stoi(f[3]), std::stoll(f[4]),
                                    std::stoi(f[5]), std::stod(f[6]), std::stoll(f[7]), f[8],
                                    loanStatusFromString(f[9]), std::stoi(f[10]), f[11], f[12], f[13]);
            } else if (tag == "M") {
                need(9);
                ContactMessage m;
                m.id = std::stoi(f[1]); m.name = f[2]; m.email = f[3]; m.phone = f[4]; m.subject = f[5];
                m.message = f[6]; m.isRead = f[7] == "1"; m.createdAt = f[8];
                messages_.push_back(std::move(m));
            } else if (tag == "B") {
                need(7);
                Branch b;
                b.id = std::stoi(f[1]); b.name = f[2]; b.city = f[3]; b.address = f[4]; b.phone = f[5]; b.hours = f[6];
                branches_.push_back(std::move(b));
            } else if (tag == "G") {
                need(7);
                AuditEntry g;
                g.id = std::stoi(f[1]); g.userId = std::stoi(f[2]); g.username = f[3]; g.action = f[4];
                g.details = f[5]; g.createdAt = f[6];
                audit_.push_back(std::move(g));
            } else {
                throw BankError("Corrupt data file");
            }
        } catch (const BankError&) {
            throw BankError("Corrupt data file at line " + std::to_string(lineNo));
        } catch (const std::exception&) {
            throw BankError("Corrupt data file at line " + std::to_string(lineNo));
        }
    }
}


void Bank::seed() {
    auto mk = [&](Role role, const std::string& username, const std::string& pw, const std::string& name,
                  const std::string& nid, const std::string& phone, const std::string& email,
                  const std::string& address) {
        UserData d;
        d.username = username; d.passwordHash = PasswordHasher::hash(pw); d.fullName = name;
        d.nationalId = nid; d.phone = phone; d.email = email; d.address = address;
        d.createdAt = util::isoNow();
        return insertUser(role, std::move(d));
    };
    int admin = mk(Role::Admin, "admin", "admin123", "Mohamed Abdelrahman (System Admin)", "", "", "admin@oasis-bank.example", "");
    int teller = mk(Role::Teller, "teller", "teller123", "Sara Mahmoud (Teller)", "", "", "teller@oasis-bank.example", "");
    int ahmed = mk(Role::Customer, "ahmed", "ahmed123", "Ahmed Hassan Ali", "29901011234567", "01012345678", "ahmed@example.com", "12 Nile St, Giza");
    int mona = mk(Role::Customer, "mona", "mona1234", "Mona Saeed Ibrahim", "29505059876543", "01123456789", "mona@example.com", "45 Gomhoria St, Assiut");
    int youssef = mk(Role::Customer, "youssef", "youssef123", "Youssef Khaled Mahmoud", "30002021357924", "01234567890", "", "8 Saad Zaghloul St, Alexandria");

    std::time_t t0 = std::time(nullptr);
    auto ago = [&](int days, int hours) { return util::isoTime(t0 - (static_cast<std::time_t>(days) * 24 + hours) * 3600); };

    Account& a1 = insertAccount(ahmed, AccountType::Savings);
    Account& a2 = insertAccount(ahmed, AccountType::Current);
    Account& a3 = insertAccount(mona, AccountType::Current);
    Account& a4 = insertAccount(youssef, AccountType::Savings);

    struct Step { Account* acc; TxType type; Cents egp; const char* desc; int days, hours; };
    std::vector<Step> plan = {
        {&a1, TxType::Deposit, 100000, "Opening deposit", 7, 3}, {&a1, TxType::Deposit, 30000, "Cash deposit", 5, 2},
        {&a1, TxType::Withdraw, 5000, "Cash withdrawal", 3, 4}, {&a2, TxType::Deposit, 25000, "Opening deposit", 7, 5},
        {&a2, TxType::Withdraw, 6500, "Cash withdrawal", 4, 1}, {&a3, TxType::Deposit, 50000, "Opening deposit", 6, 6},
        {&a3, TxType::Withdraw, 7700, "Cash withdrawal", 2, 3}, {&a4, TxType::Deposit, 12000, "Opening deposit", 6, 2},
        {&a4, TxType::Withdraw, 2200, "Cash withdrawal", 1, 5}, {&a2, TxType::Deposit, 4000, "Cash deposit", 0, 2}};
    for (const auto& s : plan) applyTx(*s.acc, s.type, s.egp * 100, s.desc, "", teller, ago(s.days, s.hours));

    std::string when = ago(1, 2);
    applyTx(a2, TxType::TransferOut, 300000, "Dues payment", a3.number() + " - Mona Saeed Ibrahim", ahmed, when);
    applyTx(a3, TxType::TransferIn, 300000, "Dues payment", a2.number() + " - Ahmed Hassan Ali", ahmed, when);

    loans_.emplace_back(1, mona, a3.id(), 6'000'000, 24, cfg_.loanAnnualRate,
                        Loan::monthlyPayment(6'000'000, 24, cfg_.loanAnnualRate), "Equipping a clinic",
                        LoanStatus::Pending, 0, "", ago(0, 5), "");

    ContactMessage m;
    m.id = 1; m.name = "Noura Ahmed"; m.email = "nora@example.com"; m.phone = "01098765432";
    m.subject = "Question about opening an account";
    m.message = "I would like to know which documents are needed to open a savings account.";
    m.createdAt = ago(0, 9);
    messages_.push_back(m);

    branches_.push_back({1, "Main Branch", "Cairo", "15 Talaat Harb St, Downtown", "0227000001", "Sun-Thu: 9 AM - 3 PM"});
    branches_.push_back({2, "Alexandria Branch", "Alexandria", "22 Horreya Rd, Smouha", "0327000002", "Sun-Thu: 9 AM - 3 PM"});
    branches_.push_back({3, "Assiut Branch", "Assiut", "7 Gomhoria St", "0887000003", "Sun-Thu: 9 AM - 2 PM"});

    audit(users_[static_cast<std::size_t>(admin - 1)].get(), "system_seed", "Demo data created");
    (void)youssef;
}

Session Bank::login(const std::string& usernameIn, const std::string& password, Portal portal) {
    std::string username = validate::text(usernameIn, "Username", true, 0, 50);
    if (password.empty() || password.size() > 128) throw ValidationError("Password is required");

    std::string key = util::toLower(username);
    std::time_t now = std::time(nullptr);
    auto& fails = loginFails_[key];
    fails.erase(std::remove_if(fails.begin(), fails.end(),
                               [&](std::time_t t) { return now - t >= cfg_.loginWindowSec; }),
                fails.end());
    if (static_cast<int>(fails.size()) >= cfg_.maxLoginFails)
        throw AuthError("Too many failed attempts. Try again in a few minutes.");

    User* u = findUsername(username);
 
    bool passwordOk = PasswordHasher::verify(password, u ? u->passwordHash() : dummyHash_) && u != nullptr;
    bool roleOk = u && (portal == Portal::Staff ? u->isStaff() : u->role() == Role::Customer);
    if (!passwordOk || !roleOk || !u->active()) {
        fails.push_back(now);
        audit(nullptr, "login_failed", "username=" + username);
        save();
        throw AuthError("Invalid username or password");
    }
    loginFails_.erase(key);
    audit(u, "login", portal == Portal::Staff ? "portal=staff" : "portal=customer");
    save();
    return Session(u, cfg_.sessionTtlSec, now);
}

void Bank::logout(const User& actor) {
    audit(&actor, "logout", "");
    save();
}

void Bank::changePassword(const User& actor, const std::string& current, const std::string& next) {
    User* u = findUser(actor.id());
    if (!u || !u->active()) throw AuthError("Session ended, please log in again");
    if (!PasswordHasher::verify(current, u->passwordHash())) throw AuthError("Current password is incorrect");
    validate::password(next);
    if (next == current) throw ValidationError("New password must differ from the current one");
    u->setPasswordHash(PasswordHasher::hash(next));
    audit(u, "change_password", "");
    save();
}


void Bank::submitContact(const std::string& nameIn, const std::string& emailIn, const std::string& phoneIn,
                         const std::string& subjectIn, const std::string& messageIn) {
    std::time_t now = std::time(nullptr);
    contactHits_.erase(std::remove_if(contactHits_.begin(), contactHits_.end(),
                                      [&](std::time_t t) { return now - t >= 600; }),
                       contactHits_.end());
    if (contactHits_.size() >= 5) throw ValidationError("Too many messages sent, try again later");

    ContactMessage m;
    m.name = validate::text(nameIn, "Name", true, 2, 80);
    m.email = validate::text(emailIn, "Email", true, 0, 120);
    if (!validate::isEmail(m.email)) throw ValidationError("Email is invalid");
    m.phone = validate::text(phoneIn, "Phone", false, 0, 20);
    if (!m.phone.empty() && !validate::isPhone(m.phone)) throw ValidationError("Phone number is invalid");
    m.subject = validate::text(subjectIn, "Subject", true, 3, 120);
    m.message = validate::text(messageIn, "Message", true, 10, 1000);
    int mx = 0;
    for (const auto& x : messages_) mx = std::max(mx, x.id);
    m.id = mx + 1;
    m.createdAt = util::isoNow();
    messages_.push_back(std::move(m));
    contactHits_.push_back(now);
    save();
}


std::vector<const Account*> Bank::myAccounts(const User& actor) const {
    const User& me = require(actor, Permission::ViewOwnAccounts);
    std::vector<const Account*> out;
    for (const auto& a : accounts_)
        if (a->customerId() == me.id() && a->status() != AccountStatus::Closed) out.push_back(a.get());
    return out;
}

std::pair<const Account*, std::vector<const Transaction*>> Bank::statement(const User& actor, int accountId) const {
    const User& me = require(actor, Permission::ViewOwnAccounts);
    const Account* acc = findAccount(accountId);
    if (!acc || acc->customerId() != me.id()) throw NotFoundError("Account not found");
    std::vector<const Transaction*> list;
    for (auto it = txs_.rbegin(); it != txs_.rend() && list.size() < 200; ++it)
        if (it->accountId() == acc->id()) list.push_back(&*it);
    return {acc, list};
}

std::string Bank::beneficiaryName(const User& actor, const std::string& accountNumber) const {
    require(actor, Permission::Transfer);
    const Account* acc = findAccountNumber(util::trim(accountNumber));
    if (!acc || !acc->isActive()) throw NotFoundError("Beneficiary account not found or inactive");
    return customerName(acc->customerId());
}

Receipt Bank::transfer(const User& actor, int fromId, const std::string& toNumberIn, const std::string& amountIn,
                       const std::string& descIn) {
    const User& me = require(actor, Permission::Transfer);
    std::string toNumber = validate::text(toNumberIn, "Beneficiary account number", true, 0, 20);
    if (toNumber.size() != 12 || !std::all_of(toNumber.begin(), toNumber.end(), ::isdigit))
        throw ValidationError("Account number must be 12 digits");
    Cents amount = validate::parseAmount(amountIn, "Amount", cfg_.transferLimit);
    std::string desc = validate::text(descIn, "Description", false, 0, 120);
    if (desc.empty()) desc = "Transfer";

    Account* src = findAccount(fromId);
    if (!src || src->customerId() != me.id()) throw NotFoundError("Source account not found");
    if (!src->isActive()) throw ValidationError("Your account is not active, contact the bank");
    Account* dst = findAccountNumber(toNumber);
    if (!dst || !dst->isActive()) throw NotFoundError("Beneficiary account not found or inactive");
    if (dst->id() == src->id()) throw ValidationError("Cannot transfer to the same account");

    Cents spentToday = 0;
    std::string today = util::dateOf(util::isoNow());
    for (const auto& t : txs_) {
        if (t.type() != TxType::TransferOut || util::dateOf(t.createdAt()) != today) continue;
        const Account* a = findAccount(t.accountId());
        if (a && a->customerId() == me.id()) spentToday += t.amount();
    }
    if (spentToday + amount > cfg_.dailyTransferLimit * 100)
        throw ValidationError("Daily transfer limit exceeded (" + validate::money(cfg_.dailyTransferLimit * 100) + " EGP)");

  
    Cents srcBefore = src->balance(), dstBefore = dst->balance();
    std::size_t txBefore = txs_.size(), auditBefore = audit_.size();
    try {
        std::string when = util::isoNow();
        auto out = applyTx(*src, TxType::TransferOut, amount, desc, dst->number() + " - " + customerName(dst->customerId()), me.id(), when);
        applyTx(*dst, TxType::TransferIn, amount, desc, src->number() + " - " + me.fullName(), me.id(), when);
        audit(&me, "transfer", "from=" + src->number() + " to=" + dst->number() + " amount=" + validate::egp(amount));
        save();
        Receipt r;
        r.reference = out.second; r.fromAccount = src->number(); r.toAccount = dst->number();
        r.toName = customerName(dst->customerId()); r.amount = amount; r.balance = out.first;
        r.description = desc; r.createdAt = when;
        return r;
    } catch (...) {
        src->setBalance(srcBefore); dst->setBalance(dstBefore);
        txs_.erase(txs_.begin() + static_cast<std::ptrdiff_t>(txBefore), txs_.end());
        audit_.erase(audit_.begin() + static_cast<std::ptrdiff_t>(auditBefore), audit_.end());
        throw;
    }
}

std::vector<const Loan*> Bank::myLoans(const User& actor) const {
    const User& me = require(actor, Permission::RequestLoan);
    std::vector<const Loan*> out;
    for (auto it = loans_.rbegin(); it != loans_.rend(); ++it)
        if (it->customerId() == me.id()) out.push_back(&*it);
    return out;
}

Cents Bank::requestLoan(const User& actor, int accountId, const std::string& amountIn, int months,
                        const std::string& purposeIn) {
    const User& me = require(actor, Permission::RequestLoan);
    Cents amount = validate::parseAmount(amountIn, "Loan amount", cfg_.loanMax);
    if (amount < cfg_.loanMin * 100) throw ValidationError("Minimum loan is " + validate::money(cfg_.loanMin * 100) + " EGP");
    if (months < cfg_.monthsMin || months > cfg_.monthsMax)
        throw ValidationError("Loan term must be between " + std::to_string(cfg_.monthsMin) + " and " +
                              std::to_string(cfg_.monthsMax) + " months");
    std::string purpose = validate::text(purposeIn, "Loan purpose", true, 3, 200);
    const Account* acc = findAccount(accountId);
    if (!acc || acc->customerId() != me.id() || !acc->isActive()) throw ValidationError("Invalid disbursement account");
    int pending = 0, mx = 0;
    for (const auto& l : loans_) {
        mx = std::max(mx, l.id());
        if (l.customerId() == me.id() && l.status() == LoanStatus::Pending) ++pending;
    }
    if (pending >= 2) throw ValidationError("You already have two pending requests, wait for a decision");
    Cents pmt = Loan::monthlyPayment(amount, months, cfg_.loanAnnualRate);
    loans_.emplace_back(mx + 1, me.id(), acc->id(), amount, months, cfg_.loanAnnualRate, pmt, purpose,
                        LoanStatus::Pending, 0, "", util::isoNow(), "");
    audit(&me, "loan_apply", "loan=" + std::to_string(mx + 1) + " amount=" + validate::egp(amount) +
                                 " months=" + std::to_string(months));
    save();
    return pmt;
}

BankStats Bank::stats(const User& actor) const {
    require(actor, Permission::ViewReports);
    BankStats s;
    for (const auto& u : users_) if (u->role() == Role::Customer) ++s.customers;
    for (const auto& a : accounts_) if (a->status() != AccountStatus::Closed) { ++s.accounts; s.totalDeposits += a->balance(); }
    for (const auto& l : loans_) if (l.status() == LoanStatus::Pending) ++s.pendingLoans;
    for (const auto& m : messages_) if (!m.isRead) ++s.unreadMessages;

    std::time_t now = std::time(nullptr);
    std::string today = util::dateOf(util::isoTime(now));
    for (int i = 6; i >= 0; --i) s.daily.push_back({util::dateOf(util::isoTime(now - static_cast<std::time_t>(i) * 86400)), 0});
    for (const auto& t : txs_) {
        if (t.type() == TxType::TransferIn) continue;         
        std::string d = util::dateOf(t.createdAt());
        if (d == today) { ++s.todayCount; s.todayVolume += t.amount(); }
        for (auto& dv : s.daily) if (dv.date == d) dv.volume += t.amount();
    }
    return s;
}

static bool containsCI(const std::string& hay, const std::string& needleLower) {
    return util::toLower(hay).find(needleLower) != std::string::npos;
}

std::vector<CustomerRow> Bank::customers(const User& actor, const std::string& query) const {
    require(actor, Permission::ViewReports);
    std::string q = util::toLower(util::trim(query));
    std::vector<CustomerRow> out;
    for (auto it = users_.rbegin(); it != users_.rend() && out.size() < 200; ++it) {
        const User& u = **it;
        if (u.role() != Role::Customer) continue;
        if (!q.empty() && !containsCI(u.fullName(), q) && !containsCI(u.username(), q) &&
            !containsCI(u.nationalId(), q) && !containsCI(u.phone(), q)) continue;
        CustomerRow row{&u, 0, 0};
        for (const auto& a : accounts_)
            if (a->customerId() == u.id() && a->status() != AccountStatus::Closed) { ++row.accountsCount; row.totalBalance += a->balance(); }
        out.push_back(row);
    }
    return out;
}

const User& Bank::customer(const User& actor, int customerId) const {
    require(actor, Permission::ViewReports);
    const User* u = findUser(customerId);
    if (!u || u->role() != Role::Customer) throw NotFoundError("Customer not found");
    return *u;
}

std::vector<const Account*> Bank::accountsOfCustomer(const User& actor, int customerId) const {
    customer(actor, customerId);
    std::vector<const Account*> out;
    for (const auto& a : accounts_) if (a->customerId() == customerId) out.push_back(a.get());
    return out;
}

std::vector<AccountRow> Bank::accounts(const User& actor, const std::string& query) const {
    require(actor, Permission::ViewReports);
    std::string q = util::toLower(util::trim(query));
    std::vector<AccountRow> out;
    for (auto it = accounts_.rbegin(); it != accounts_.rend() && out.size() < 200; ++it) {
        std::string name = customerName((*it)->customerId());
        if (!q.empty() && !containsCI((*it)->number(), q) && !containsCI(name, q)) continue;
        out.push_back({it->get(), name});
    }
    return out;
}

std::vector<TxRow> Bank::transactions(const User& actor, const std::string& accountNumber, int limit) const {
    require(actor, Permission::ViewReports);
    std::string number = util::trim(accountNumber);
    std::size_t cap = static_cast<std::size_t>(std::max(1, std::min(limit, 200)));
    std::vector<TxRow> out;
    for (auto it = txs_.rbegin(); it != txs_.rend() && out.size() < cap; ++it) {
        const Account* a = findAccount(it->accountId());
        if (!a || (!number.empty() && a->number() != number)) continue;
        out.push_back({&*it, a->number(), customerName(a->customerId())});
    }
    return out;
}

std::vector<const Loan*> Bank::loans(const User& actor, const std::string& status) const {
    require(actor, Permission::ViewReports);
    if (!status.empty()) loanStatusFromString(status);   
    std::vector<const Loan*> out;
    for (const auto& l : loans_) if (status.empty() || loanStatusToString(l.status()) == status) out.push_back(&l);
    std::stable_sort(out.begin(), out.end(), [](const Loan* a, const Loan* b) {
        bool pa = a->status() == LoanStatus::Pending, pb = b->status() == LoanStatus::Pending;
        if (pa != pb) return pa;                 
        return a->id() > b->id();
    });
    if (out.size() > 200) out.resize(200);
    return out;
}

std::vector<const ContactMessage*> Bank::messages(const User& actor) const {
    require(actor, Permission::ViewReports);
    std::vector<const ContactMessage*> out;
    for (auto it = messages_.rbegin(); it != messages_.rend(); ++it) out.push_back(&*it);
    return out;
}

std::vector<const User*> Bank::employees(const User& actor) const {
    require(actor, Permission::ManageEmployees);
    std::vector<const User*> out;
    for (const auto& u : users_) if (u->isStaff()) out.push_back(u.get());
    return out;
}

std::vector<const AuditEntry*> Bank::auditLog(const User& actor, int limit) const {
    require(actor, Permission::ViewAudit);
    std::vector<const AuditEntry*> out;
    for (auto it = audit_.rbegin(); it != audit_.rend() && static_cast<int>(out.size()) < limit; ++it) out.push_back(&*it);
    return out;
}


UserData Bank::validateNewUser(Role role, const NewUserData& d) const {
    bool isCustomer = role == Role::Customer;
    UserData u;
    u.nationalId = validate::text(d.nationalId, "National ID", isCustomer, 0, 14);
    if (!u.nationalId.empty() && !validate::isNationalId(u.nationalId)) throw ValidationError("National ID must be 14 digits");
    u.phone = validate::text(d.phone, "Phone", isCustomer, 0, 20);
    if (!u.phone.empty() && !validate::isPhone(u.phone)) throw ValidationError("Phone number is invalid");
    u.email = validate::text(d.email, "Email", false, 0, 120);
    if (!u.email.empty() && !validate::isEmail(u.email)) throw ValidationError("Email is invalid");
    u.username = validate::username(d.username);
    validate::password(d.password);
    u.fullName = validate::text(d.fullName, "Full name", true, 3, 80);
    u.address = validate::text(d.address, "Address", false, 0, 200);
    for (const auto& x : users_)
        if (util::toLower(x->username()) == util::toLower(u.username) ||
            (!u.nationalId.empty() && x->nationalId() == u.nationalId))
            throw ValidationError("Username or national ID is already in use");
    u.passwordHash = PasswordHasher::hash(d.password);  
    u.createdAt = util::isoNow();
    return u;
}

int Bank::createCustomer(const User& actor, const NewUserData& data) {
    User& me = require(actor, Permission::ManageCustomers);
    UserData v = validateNewUser(Role::Customer, data);
    int id = insertUser(Role::Customer, std::move(v));
    audit(&me, "customer_create", "customer=" + data.username);
    save();
    return id;
}

void Bank::updateCustomer(const User& actor, int customerId, const CustomerUpdate& up) {
    User& me = require(actor, Permission::ManageCustomers);
    User* u = findUser(customerId);
    if (!u || u->role() != Role::Customer) throw NotFoundError("Customer not found");
    std::string name = validate::text(up.fullName, "Full name", true, 3, 80);
    std::string phone = validate::text(up.phone, "Phone", true, 0, 20);
    if (!validate::isPhone(phone)) throw ValidationError("Phone number is invalid");
    std::string email = validate::text(up.email, "Email", false, 0, 120);
    if (!email.empty() && !validate::isEmail(email)) throw ValidationError("Email is invalid");
    std::string address = validate::text(up.address, "Address", false, 0, 200);
    if (up.active || up.newPassword) require(actor, Permission::ResetCustomerAccess);  
    std::string newHash;
    if (up.newPassword) { validate::password(*up.newPassword); newHash = PasswordHasher::hash(*up.newPassword); }

    u->setProfile(name, phone, email, address);
    if (up.active) { u->setActive(*up.active); audit(&me, "customer_active", "customer=" + u->username() + " active=" + (*up.active ? "true" : "false")); }
    if (up.newPassword) { u->setPasswordHash(newHash); audit(&me, "customer_reset_password", "customer=" + u->username()); }
    audit(&me, "customer_update", "customer=" + u->username());
    save();
}

std::string Bank::openAccount(const User& actor, int customerId, AccountType type, const std::string& initialDeposit) {
    User& me = require(actor, Permission::ManageCustomers);
    std::string init = util::trim(initialDeposit);
    bool hasInitial = !(init.empty() || init == "0");
    Cents amount = hasInitial ? validate::parseAmount(init, "Opening deposit") : 0;
    const User* c = findUser(customerId);
    if (!c || c->role() != Role::Customer) throw NotFoundError("Customer not found");
    if (!c->active()) throw ValidationError("Customer account is disabled");
    Account& acc = insertAccount(customerId, type);
    if (hasInitial) applyTx(acc, TxType::Deposit, amount, "Opening deposit", "", me.id());
    audit(&me, "account_open", "account=" + acc.number() + " customer=" + c->username() + " type=" + accountTypeToString(type));
    save();
    return acc.number();
}

Cents Bank::cashOperation(const User& actor, int accountId, TxType kind, const std::string& amountIn,
                          const std::string& descIn) {
    User& me = require(actor, Permission::CashOperations);
    if (kind != TxType::Deposit && kind != TxType::Withdraw) throw ValidationError("Invalid operation");
    Cents amount = validate::parseAmount(amountIn, "Amount", cfg_.cashLimit);
    std::string desc = validate::text(descIn, "Description", false, 0, 120);
    if (desc.empty()) desc = kind == TxType::Deposit ? "Cash deposit" : "Cash withdrawal";
    Account* acc = findAccount(accountId);
    if (!acc) throw NotFoundError("Account not found");
    if (!acc->isActive()) throw ValidationError("Account is not active");
    auto r = applyTx(*acc, kind, amount, desc, "", me.id());
    audit(&me, txTypeToString(kind), "account=" + acc->number() + " amount=" + validate::egp(amount));
    save();
    return r.first;
}

void Bank::setAccountStatus(const User& actor, int accountId, AccountStatus status) {
    User& me = require(actor, Permission::FreezeAccounts);
    Account* acc = findAccount(accountId);
    if (!acc) throw NotFoundError("Account not found");
    if (acc->status() == AccountStatus::Closed) throw ValidationError("Account is permanently closed");
    if (status == AccountStatus::Closed && acc->balance() != 0) throw ValidationError("Cannot close an account with a non-zero balance");
    std::string before = accountStatusToString(acc->status());
    acc->setStatus(status);
    audit(&me, "account_status", "account=" + acc->number() + " " + before + "->" + accountStatusToString(status));
    save();
}

void Bank::decideLoan(const User& actor, int loanId, bool approve, const std::string& noteIn) {
    User& me = require(actor, Permission::DecideLoans);
    Loan* loan = nullptr;
    for (auto& l : loans_) if (l.id() == loanId) loan = &l;
    if (!loan) throw NotFoundError("Request not found");
    if (loan->status() != LoanStatus::Pending) throw ValidationError("A decision was already made on this request");
    std::string note = validate::text(noteIn, "Note", !approve, 0, 200);
    if (approve) {
        Account* acc = findAccount(loan->accountId());
        if (!acc || !acc->isActive()) throw ValidationError("Disbursement account is not active, cannot approve");
        applyTx(*acc, TxType::Deposit, loan->amount(), "Loan disbursement #" + std::to_string(loan->id()), "", me.id());
    }
    loan->decide(approve ? LoanStatus::Approved : LoanStatus::Rejected, me.id(), note, util::isoNow());
    audit(&me, approve ? "loan_approve" : "loan_reject", "loan=" + std::to_string(loan->id()) + " amount=" + validate::egp(loan->amount()));
    save();
}

void Bank::markMessageRead(const User& actor, int messageId) {
    require(actor, Permission::ViewReports);
    for (auto& m : messages_)
        if (m.id == messageId) { m.isRead = true; save(); return; }
    throw NotFoundError("Message not found");
}

int Bank::createEmployee(const User& actor, Role role, const NewUserData& data) {
    User& me = require(actor, Permission::ManageEmployees);
    if (role == Role::Customer) throw ValidationError("Invalid role");
    UserData v = validateNewUser(role, data);
    int id = insertUser(role, std::move(v));
    audit(&me, "employee_create", "employee=" + data.username + " role=" + roleToString(role));
    save();
    return id;
}

void Bank::setEmployeeActive(const User& actor, int employeeId, bool active) {
    User& me = require(actor, Permission::ManageEmployees);
    User* u = findUser(employeeId);
    if (!u || !u->isStaff()) throw NotFoundError("Employee not found");
    if (u->id() == me.id() && !active) throw ValidationError("You cannot disable your own account");
    u->setActive(active);
    audit(&me, "employee_active", "employee=" + u->username() + " active=" + (active ? "true" : "false"));
    save();
}

void Bank::resetEmployeePassword(const User& actor, int employeeId, const std::string& newPassword) {
    User& me = require(actor, Permission::ManageEmployees);
    User* u = findUser(employeeId);
    if (!u || !u->isStaff()) throw NotFoundError("Employee not found");
    validate::password(newPassword);
    u->setPasswordHash(PasswordHasher::hash(newPassword));
    audit(&me, "employee_reset_password", "employee=" + u->username());
    save();
}

} 
