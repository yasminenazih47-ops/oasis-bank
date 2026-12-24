
#include <iostream>
#include <string>

#include "Bank.h"
#include "ConsoleUI.h"

int main(int argc, char** argv) {
    std::string dataFile = "bank.dat";
    for (int i = 1; i + 1 < argc; ++i)
        if (std::string(argv[i]) == "--data") dataFile = argv[i + 1];

    try {
        oasis::Bank bank(dataFile);
        bank.load();
        oasis::ConsoleIO io(std::cin, std::cout);
        oasis::MainMenu(bank, io).run();
    } catch (const std::exception& e) {
        std::cerr << "Fatal error: " << e.what() << '\n';
        return 1;
    }
    return 0;
}
