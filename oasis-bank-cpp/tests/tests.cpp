
#include <algorithm>
#include <filesystem>
#include <fstream>
#include <functional>
#include <iostream>
#include <memory>

#include "Bank.h"
#include "Password.h"

using namespace oasis;
namespace fs = std::filesystem;

static int g_checks = 0, g_failed = 0;
static std::string g_current;

#define CHECK(cond)                                                                   \
    do {                                                                              \
        ++g_checks;                                                                   \
        if (!(cond)) {                                                                \
            ++g_failed;                                                               \
            std::cout << "  FAIL [" << g_current << "] line " << __LINE__ << ": " #cond "\n"; \
        }                                                                             \
    } while (0)

#define THROWS(expr, ExType)                                                          \
    do {                                                                              \
        ++g_checks;                                                                   \
        bool caught = false;                                                          \
        try { (void)(expr); } catch (const ExType&) { caught = true; } catch (...) {} \
        if (!caught) {                                                                \
            ++g_failed;                                                               \
            std::cout << "  FAIL [" << g_current << "] line " << __LINE__ << ": expected " #ExType " from " #expr "\n"; \
        }                                                                             \
    } while (0)


struct Fixture {
    std::string path;
    std::unique_ptr<Bank> bank;
    explicit Fixture(BankConfig cfg = BankConfig()) {
        static int n = 0;
        path = (fs::temp_directory_path() / ("oasis_test_" + std::to_string(::time(nullptr)) + "_" + std::to_string(++n) + ".dat")).string();
        bank = std::make_unique<Bank>(path, cfg);
        bank->load();
    }
    ~Fixture() { std::error_code ec; fs::remove(path, ec); fs::remove(path + ".tmp", ec); }
    Session customer(const std::string& u, const std::string& p) { return bank->login(u, p, Portal::Customer); }
    Session staff(const std::string& u, const std::string& p) { return bank->login(u, p, Portal::Staff); }
    int accountIdOf(const Session& admin, const std::string& username, std::size_t index = 0) {
        for (const auto& row : bank->customers(admin.user(), username))
            if (row.user->username() == username) return bank->accountsOfCustomer(admin.user(), row.user->id()).at(index)->id();
        return -1;
    }
    Cents totalBalance(const Session& admin) { return bank->stats(admin.user()).totalDeposits; }
};

static void run(const std::string& name, const std::function<void()>& fn) {
    g_current = name;
    int before = g_failed;
    try { fn(); }
    catch (const std::exception& e) { ++g_failed; std::cout << "  FAIL [" << name << "] unexpected exception: " << e.what() << "\n"; }
    std::cout << (g_failed == before ? "ok    " : "FAILED ") << name << "\n";
}

int main() {
    run("SHA-256 matches the standard test vector", [] {
        CHECK(PasswordHasher::sha256Hex("abc") == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        CHECK(PasswordHasher::sha256Hex("") == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    });

    run("password hashing: salted, not plain text, verifiable", [] {
        std::string h1 = PasswordHasher::hash("secret123"), h2 = PasswordHasher::hash("secret123");
        CHECK(h1 != h2);
        CHECK(h1.find("secret123") == std::string::npos);
        CHECK(PasswordHasher::verify("secret123", h1));
        CHECK(!PasswordHasher::verify("secret124", h1));
        CHECK(!PasswordHasher::verify("secret123", "garbage"));
    });

    run("amount parsing and formatting (integer cents)", [] {
        CHECK(validate::parseAmount("100") == 10000);
        CHECK(validate::parseAmount("12.5") == 1250);
        CHECK(validate::parseAmount("12.50") == 1250);
        CHECK(validate::parseAmount("1.500") == 150);
        CHECK(validate::parseAmount("0.01") == 1);
        for (const char* bad : {"abc", "-5", "0", "0.00", "1.234", "1e3", "", "1,5", "10000001"})
            THROWS(validate::parseAmount(bad), ValidationError);
        CHECK(validate::egp(123450) == "1234.50");
        CHECK(validate::egp(5) == "0.05");
        CHECK(validate::money(123456789) == "1,234,567.89");
        CHECK(validate::money(99) == "0.99");
    });

    run("loan monthly payment formula", [] {
        CHECK(Loan::monthlyPayment(100000, 12, 0.12) == 8885);          
        Cents p = Loan::monthlyPayment(6'000'000, 24, 0.14);
        CHECK(p * 24 > 6'000'000 && p * 24 < 6'000'000 * 13 / 10);
    });

    run("inheritance and polymorphism: Admin is a Teller, users and accounts via base pointers", [] {
        std::vector<std::unique_ptr<User>> v;
        v.push_back(makeUser(Role::Customer, UserData{}));
        v.push_back(makeUser(Role::Teller, UserData{}));
        v.push_back(makeUser(Role::Admin, UserData{}));
        CHECK(v[0]->role() == Role::Customer && v[1]->role() == Role::Teller && v[2]->role() == Role::Admin);
        CHECK(dynamic_cast<Teller*>(v[2].get()) != nullptr);            
        CHECK(dynamic_cast<Admin*>(v[1].get()) == nullptr);
        CHECK(!v[0]->can(Permission::ViewReports) && v[0]->can(Permission::Transfer));
        CHECK(v[1]->can(Permission::CashOperations) && !v[1]->can(Permission::DecideLoans));
        CHECK(v[2]->can(Permission::CashOperations) && v[2]->can(Permission::DecideLoans) && v[2]->can(Permission::ViewAudit));
        CHECK(!v[1]->isStaff() == false && !v[0]->isStaff() == true);

        std::unique_ptr<Account> s = makeAccount(AccountType::Savings, 1, "100000000001", 1, 0, AccountStatus::Active, "");
        std::unique_ptr<Account> c = makeAccount(AccountType::Current, 2, "100000000002", 1, 0, AccountStatus::Active, "");
        CHECK(s->typeName() == "Savings" && c->typeName() == "Current");
        s->credit(500);
        THROWS(s->debit(501), InsufficientFundsError);
        CHECK(s->balance() == 500);
        s->debit(500);
        CHECK(s->balance() == 0);
    });

    run("login and portal separation", [] {
        Fixture f;
        CHECK(f.customer("ahmed", "ahmed123").user().role() == Role::Customer);
        CHECK(f.staff("admin", "admin123").user().role() == Role::Admin);
        CHECK(f.staff("teller", "teller123").user().role() == Role::Teller);
        CHECK(f.customer("AHMED", "ahmed123").user().username() == "ahmed");         
        THROWS(f.staff("ahmed", "ahmed123"), AuthError);                              
        THROWS(f.customer("admin", "admin123"), AuthError);                           
        THROWS(f.customer("ahmed", "wrong"), AuthError);
        THROWS(f.customer("nobody", "ahmed123"), AuthError);
    });

    run("lockout after 5 failed attempts", [] {
        Fixture f;
        for (int i = 0; i < 5; ++i) THROWS(f.customer("mona", "bad-pass-1"), AuthError);
        THROWS(f.customer("mona", "mona1234"), AuthError);                           
        CHECK(f.customer("youssef", "youssef123").user().username() == "youssef");     
    });

    run("permission checks are enforced by the Bank", [] {
        Fixture f;
        Session teller = f.staff("teller", "teller123"), cust = f.customer("ahmed", "ahmed123");
        THROWS(f.bank->stats(cust.user()), PermissionError);
        THROWS(f.bank->customers(cust.user()), PermissionError);
        THROWS(f.bank->decideLoan(teller.user(), 1, true, ""), PermissionError);
        THROWS(f.bank->auditLog(teller.user()), PermissionError);
        THROWS(f.bank->employees(teller.user()), PermissionError);
        THROWS(f.bank->setAccountStatus(teller.user(), 1, AccountStatus::Frozen), PermissionError);
        THROWS(f.bank->myAccounts(teller.user()), PermissionError);                   
        THROWS(f.bank->cashOperation(cust.user(), 1, TxType::Deposit, "10", ""), PermissionError);
    });

    run("cash deposit and withdrawal", [] {
        Fixture f;
        Session teller = f.staff("teller", "teller123");
        int acc = f.accountIdOf(teller, "mona");
        Cents before = f.bank->accountsOfCustomer(teller.user(), f.bank->customers(teller.user(), "mona")[0].user->id())[0]->balance();
        CHECK(f.bank->cashOperation(teller.user(), acc, TxType::Deposit, "100.50", "") == before + 10050);
        CHECK(f.bank->cashOperation(teller.user(), acc, TxType::Withdraw, "100.50", "") == before);
        for (const char* bad : {"-5", "0", "abc", "1.234", "500001"})
            THROWS(f.bank->cashOperation(teller.user(), acc, TxType::Deposit, bad, ""), ValidationError);
        THROWS(f.bank->cashOperation(teller.user(), acc, TxType::Withdraw, "400000", ""), InsufficientFundsError);
        THROWS(f.bank->cashOperation(teller.user(), 9999, TxType::Deposit, "10", ""), NotFoundError);
    });

    run("transfer: ownership, receipt, limits, money conservation", [] {
        Fixture f;
        Session admin = f.staff("admin", "admin123"), ahmed = f.customer("ahmed", "ahmed123");
        int a1 = f.accountIdOf(admin, "ahmed", 0);
        int monaAcc = f.accountIdOf(admin, "mona");
        std::string monaNumber = f.bank->accountNumberOf(monaAcc);
        Cents total = f.totalBalance(admin);
        Cents ahmedBefore = f.bank->myAccounts(ahmed.user())[0]->balance();

        Receipt r = f.bank->transfer(ahmed.user(), a1, monaNumber, "250.75", "rent");
        CHECK(r.amount == 25075 && r.balance == ahmedBefore - 25075 && r.toAccount == monaNumber);
        CHECK(r.toName == "Mona Saeed Ibrahim");
        CHECK(f.totalBalance(admin) == total);                                     

        THROWS(f.bank->transfer(ahmed.user(), monaAcc, monaNumber, "10", ""), NotFoundError);      
        THROWS(f.bank->transfer(ahmed.user(), a1, f.bank->accountNumberOf(a1), "10", ""), ValidationError);   
        THROWS(f.bank->transfer(ahmed.user(), a1, "123456789012", "10", ""), NotFoundError);       
        THROWS(f.bank->transfer(ahmed.user(), a1, "12345", "10", ""), ValidationError);
        THROWS(f.bank->transfer(ahmed.user(), a1, monaNumber, "100000.01", ""), ValidationError);  
        THROWS(f.bank->transfer(ahmed.user(), a1, monaNumber, "-5", ""), ValidationError);
        THROWS(f.bank->transfer(ahmed.user(), a1, monaNumber, "abc", ""), ValidationError);
        CHECK(f.totalBalance(admin) == total);
    });

    run("transfer: insufficient funds changes nothing", [] {
        Fixture f;
        Session admin = f.staff("admin", "admin123"), youssef = f.customer("youssef", "youssef123");
        int y = f.accountIdOf(admin, "youssef");
        std::string target = f.bank->accountNumberOf(f.accountIdOf(admin, "mona"));
        Cents bal = f.bank->myAccounts(youssef.user())[0]->balance();
        std::size_t txs = f.bank->transactions(admin.user(), "", 200).size();
        THROWS(f.bank->transfer(youssef.user(), y, target, "99999", ""), InsufficientFundsError);
        CHECK(f.bank->myAccounts(youssef.user())[0]->balance() == bal);
        CHECK(f.bank->transactions(admin.user(), "", 200).size() == txs);
    });

    run("transfer: daily limit", [] {
        Fixture f;
        Session admin = f.staff("admin", "admin123"), teller = f.staff("teller", "teller123"), ahmed = f.customer("ahmed", "ahmed123");
        int a1 = f.accountIdOf(admin, "ahmed", 0);
        std::string target = f.bank->accountNumberOf(f.accountIdOf(admin, "mona"));
        f.bank->cashOperation(teller.user(), a1, TxType::Deposit, "300000", "");
        f.bank->transfer(ahmed.user(), a1, target, "100000", "");
        f.bank->transfer(ahmed.user(), a1, target, "100000", "");
        THROWS(f.bank->transfer(ahmed.user(), a1, target, "1", ""), ValidationError);         
    });

    run("statement shows only the customer's own accounts", [] {
        Fixture f;
        Session admin = f.staff("admin", "admin123"), ahmed = f.customer("ahmed", "ahmed123");
        auto st = f.bank->statement(ahmed.user(), f.accountIdOf(admin, "ahmed", 1));
        CHECK(!st.second.empty());
        CHECK(st.second.front()->id() > st.second.back()->id());                              
        THROWS(f.bank->statement(ahmed.user(), f.accountIdOf(admin, "mona")), NotFoundError);
    });

    run("loan cycle: request, limits, approve with disbursement, reject needs a note", [] {
        Fixture f;
        Session admin = f.staff("admin", "admin123"), teller = f.staff("teller", "teller123"), ahmed = f.customer("ahmed", "ahmed123");
        int acc = f.accountIdOf(admin, "ahmed", 1);
        THROWS(f.bank->requestLoan(ahmed.user(), acc, "4999", 12, "car"), ValidationError);     
        THROWS(f.bank->requestLoan(ahmed.user(), acc, "10000", 5, "car"), ValidationError);     
        THROWS(f.bank->requestLoan(ahmed.user(), acc, "10000", 85, "car"), ValidationError);
        THROWS(f.bank->requestLoan(ahmed.user(), acc, "10000", 12, ""), ValidationError);
        THROWS(f.bank->requestLoan(ahmed.user(), f.accountIdOf(admin, "mona"), "10000", 12, "car"), ValidationError);
        Cents pmt = f.bank->requestLoan(ahmed.user(), acc, "10000", 12, "car");
        CHECK(pmt == Loan::monthlyPayment(1'000'000, 12, 0.14));
        f.bank->requestLoan(ahmed.user(), acc, "20000", 24, "furniture");
        THROWS(f.bank->requestLoan(ahmed.user(), acc, "30000", 24, "trip"), ValidationError);   

        int id1 = f.bank->myLoans(ahmed.user())[1]->id(), id2 = f.bank->myLoans(ahmed.user())[0]->id();
        Cents before = f.bank->myAccounts(ahmed.user())[1]->balance();
        THROWS(f.bank->decideLoan(teller.user(), id1, true, ""), PermissionError);
        f.bank->decideLoan(admin.user(), id1, true, "ok");
        CHECK(f.bank->myAccounts(ahmed.user())[1]->balance() == before + 1'000'000);
        CHECK(f.bank->myLoans(ahmed.user())[1]->status() == LoanStatus::Approved);
        THROWS(f.bank->decideLoan(admin.user(), id1, true, ""), ValidationError);             
        THROWS(f.bank->decideLoan(admin.user(), id2, false, ""), ValidationError);             
        f.bank->decideLoan(admin.user(), id2, false, "insufficient income");
        CHECK(f.bank->myLoans(ahmed.user())[0]->status() == LoanStatus::Rejected);
        CHECK(f.bank->myAccounts(ahmed.user())[1]->balance() == before + 1'000'000);
        CHECK(f.bank->loans(admin.user(), "pending").size() == 1);                              
        THROWS(f.bank->loans(admin.user(), "nonsense"), ValidationError);
    });

    run("create customer: validation, duplicates, audit", [] {
        Fixture f;
        Session teller = f.staff("teller", "teller123"), admin = f.staff("admin", "admin123");
        NewUserData d{"omar", "omar12345", "Omar Said Nabil", "29801011111111", "01011112222", "", ""};
        int id = f.bank->createCustomer(teller.user(), d);
        CHECK(f.bank->customer(teller.user(), id).username() == "omar");
        CHECK(f.bank->customer(teller.user(), id).passwordHash().find("omar12345") == std::string::npos);
        CHECK(f.customer("omar", "omar12345").user().id() == id);
        NewUserData dup = d; dup.nationalId = "29801011111112";
        THROWS(f.bank->createCustomer(teller.user(), dup), ValidationError);                   
        dup = d; dup.username = "omar2";
        THROWS(f.bank->createCustomer(teller.user(), dup), ValidationError);                    
        NewUserData bad = d; bad.username = "omar3"; bad.nationalId = "29801011111113";
        bad.password = "short1"; THROWS(f.bank->createCustomer(teller.user(), bad), ValidationError);
        bad.password = "onlyletters"; THROWS(f.bank->createCustomer(teller.user(), bad), ValidationError);
        bad.password = "12345678"; THROWS(f.bank->createCustomer(teller.user(), bad), ValidationError);
        bad.password = "goodpass1"; bad.nationalId = "123"; THROWS(f.bank->createCustomer(teller.user(), bad), ValidationError);
        bad.nationalId = "29801011111113"; bad.phone = "abc"; THROWS(f.bank->createCustomer(teller.user(), bad), ValidationError);
        bad.phone = "01011112222"; bad.username = "a b"; THROWS(f.bank->createCustomer(teller.user(), bad), ValidationError);
        bool logged = false;
        for (const AuditEntry* e : f.bank->auditLog(admin.user())) if (e->action == "customer_create") logged = true;
        CHECK(logged);
    });

    run("disabled customer: login refused and open session ends immediately", [] {
        Fixture f;
        Session admin = f.staff("admin", "admin123"), teller = f.staff("teller", "teller123"), mona = f.customer("mona", "mona1234");
        int monaId = mona.user().id();
        CustomerUpdate up{"Mona Saeed Ibrahim", "01123456789", "mona@example.com", "Assiut", false, std::nullopt};
        THROWS(f.bank->updateCustomer(teller.user(), monaId, up), PermissionError);            
        f.bank->updateCustomer(admin.user(), monaId, up);
        THROWS(f.bank->myAccounts(mona.user()), AuthError);
        THROWS(f.customer("mona", "mona1234"), AuthError);
        up.active = true;
        f.bank->updateCustomer(admin.user(), monaId, up);
        CHECK(f.customer("mona", "mona1234").user().id() == monaId);
    });

    run("account status: freeze blocks operations, close needs zero balance and is permanent", [] {
        Fixture f;
        Session admin = f.staff("admin", "admin123"), teller = f.staff("teller", "teller123"), ahmed = f.customer("ahmed", "ahmed123");
        int a1 = f.accountIdOf(admin, "ahmed", 0);
        std::string target = f.bank->accountNumberOf(f.accountIdOf(admin, "mona"));
        f.bank->setAccountStatus(admin.user(), a1, AccountStatus::Frozen);
        THROWS(f.bank->transfer(ahmed.user(), a1, target, "10", ""), ValidationError);
        THROWS(f.bank->cashOperation(teller.user(), a1, TxType::Deposit, "10", ""), ValidationError);
        THROWS(f.bank->setAccountStatus(admin.user(), a1, AccountStatus::Closed), ValidationError);   
        f.bank->setAccountStatus(admin.user(), a1, AccountStatus::Active);
        Cents bal = f.bank->myAccounts(ahmed.user())[0]->balance();
        f.bank->cashOperation(teller.user(), a1, TxType::Withdraw, validate::egp(bal), "");
        f.bank->setAccountStatus(admin.user(), a1, AccountStatus::Closed);
        THROWS(f.bank->setAccountStatus(admin.user(), a1, AccountStatus::Active), ValidationError);
        CHECK(f.bank->myAccounts(ahmed.user()).size() == 1);                                          
    });

    run("open account with opening deposit", [] {
        Fixture f;
        Session teller = f.staff("teller", "teller123"), youssef = f.customer("youssef", "youssef123");
        int yid = youssef.user().id();
        std::string number = f.bank->openAccount(teller.user(), yid, AccountType::Current, "500");
        CHECK(number.size() == 12 && number.substr(0, 2) == "10");
        CHECK(f.bank->myAccounts(youssef.user()).size() == 2);
        CHECK(f.bank->myAccounts(youssef.user())[1]->balance() == 50000);
        f.bank->openAccount(teller.user(), yid, AccountType::Savings, "");
        CHECK(f.bank->myAccounts(youssef.user()).size() == 3);
        THROWS(f.bank->openAccount(teller.user(), yid, AccountType::Savings, "abc"), ValidationError);
        THROWS(f.bank->openAccount(teller.user(), 9999, AccountType::Savings, ""), NotFoundError);
    });

    run("change password", [] {
        Fixture f;
        Session s = f.customer("ahmed", "ahmed123");
        THROWS(f.bank->changePassword(s.user(), "wrong", "newpass123"), AuthError);
        THROWS(f.bank->changePassword(s.user(), "ahmed123", "weak"), ValidationError);
        THROWS(f.bank->changePassword(s.user(), "ahmed123", "ahmed123"), ValidationError);
        f.bank->changePassword(s.user(), "ahmed123", "newpass123");
        CHECK(f.customer("ahmed", "newpass123").user().username() == "ahmed");
        THROWS(f.customer("ahmed", "ahmed123"), AuthError);
    });

    run("employees: admin only, cannot disable self", [] {
        Fixture f;
        Session admin = f.staff("admin", "admin123"), teller = f.staff("teller", "teller123");
        NewUserData d{"nadia", "nadia12345", "Nadia Farouk", "", "", "", ""};
        THROWS(f.bank->createEmployee(teller.user(), Role::Teller, d), PermissionError);
        int id = f.bank->createEmployee(admin.user(), Role::Teller, d);
        CHECK(f.staff("nadia", "nadia12345").user().role() == Role::Teller);
        THROWS(f.bank->createEmployee(admin.user(), Role::Customer, d), ValidationError);
        THROWS(f.bank->setEmployeeActive(admin.user(), admin.user().id(), false), ValidationError);
        f.bank->setEmployeeActive(admin.user(), id, false);
        THROWS(f.staff("nadia", "nadia12345"), AuthError);
        f.bank->resetEmployeePassword(admin.user(), id, "another123");
        f.bank->setEmployeeActive(admin.user(), id, true);
        CHECK(f.staff("nadia", "another123").user().id() == id);
    });

    run("contact form: validation, storage, unread count, rate limit", [] {
        Fixture f;
        Session teller = f.staff("teller", "teller123");
        THROWS(f.bank->submitContact("A", "x@y.com", "", "Hello there", "A long enough message"), ValidationError);
        THROWS(f.bank->submitContact("Ali", "not-an-email", "", "Hello there", "A long enough message"), ValidationError);
        THROWS(f.bank->submitContact("Ali", "a@b.com", "12ab", "Hello there", "A long enough message"), ValidationError);
        THROWS(f.bank->submitContact("Ali", "a@b.com", "", "Hello there", "short"), ValidationError);
        int unread = f.bank->stats(teller.user()).unreadMessages;
        f.bank->submitContact("Ali", "a@b.com", "", "Question", "I want to open an account please");
        CHECK(f.bank->stats(teller.user()).unreadMessages == unread + 1);
        f.bank->markMessageRead(teller.user(), f.bank->messages(teller.user())[0]->id);
        CHECK(f.bank->stats(teller.user()).unreadMessages == unread);
        for (int i = 0; i < 4; ++i) f.bank->submitContact("Ali", "a@b.com", "", "Question", "I want to open an account please");
        THROWS(f.bank->submitContact("Ali", "a@b.com", "", "Question", "I want to open an account please"), ValidationError);
    });

    run("session expires after idle time", [] {
        Fixture f;
        Session s = f.customer("ahmed", "ahmed123");
        std::time_t t = std::time(nullptr);
        Session fresh(const_cast<User*>(&s.user()), 1800, t);
        fresh.touch(t + 1000);
        fresh.touch(t + 2500);                            
        THROWS(fresh.touch(t + 2500 + 1801), AuthError);
    });

    run("dashboard statistics", [] {
        Fixture f;
        Session teller = f.staff("teller", "teller123");
        BankStats s = f.bank->stats(teller.user());
        CHECK(s.customers == 3 && s.accounts == 4 && s.pendingLoans == 1 && s.unreadMessages == 1);
        CHECK(s.daily.size() == 7);
        Cents sum = 0;
        for (const auto& c : f.bank->customers(teller.user())) sum += c.totalBalance;
        CHECK(sum == s.totalDeposits);
        CHECK(s.todayCount >= 1);                                                            
    });

    run("persistence: reload gives identical data, special characters survive", [] {
        Fixture f;
        Session teller = f.staff("teller", "teller123"), admin = f.staff("admin", "admin123");
        NewUserData d{"layla", "layla12345", "Layla Hany", "29901019999999", "01099998888", "", "Line1\nLine2\tTabbed \\ slash"};
        int id = f.bank->createCustomer(teller.user(), d);
        f.bank->openAccount(teller.user(), id, AccountType::Savings, "1234.56");
        Cents total = f.totalBalance(admin);
        std::size_t audits = f.bank->auditLog(admin.user(), 1000).size();

        Bank again(f.path);
        again.load();
        Session admin2 = again.login("admin", "admin123", Portal::Staff);
        CHECK(again.stats(admin2.user()).totalDeposits == total);
        CHECK(again.auditLog(admin2.user(), 1000).size() == audits + 1);                    
        CHECK(again.customer(admin2.user(), id).address() == "Line1\nLine2\tTabbed \\ slash");
        CHECK(again.login("layla", "layla12345", Portal::Customer).user().fullName() == "Layla Hany");
        CHECK(again.loans(admin2.user()).size() == 1);
        CHECK(again.branches().size() == 3);
    });

    run("corrupt data file is rejected", [] {
        std::string path = (fs::temp_directory_path() / "oasis_corrupt.dat").string();
        { std::ofstream(path) << "OASIS1\nU\t1\tonly-two-fields\n"; }
        Bank b(path);
        THROWS(b.load(), BankError);
        { std::ofstream(path) << "not a bank file\n"; }
        THROWS(b.load(), BankError);
        fs::remove(path);
    });

    std::cout << "\n" << g_checks << " checks, " << g_failed << " failed\n";
    return g_failed == 0 ? 0 : 1;
}
