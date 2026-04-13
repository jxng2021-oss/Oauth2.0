const fs = require('fs');
const path = require('path');

function printTree(dir, prefix = '') {
    // 1. Get files and filter out unwanted items BEFORE looping
    const allFiles = fs.readdirSync(dir);
    const filteredFiles = allFiles.filter(file => {
        const excludeList = ['node_modules', '.git', 'generated', 'dist', 'build'];
        // Ignore excluded list OR any hidden file/folder (starts with .)
        return !excludeList.includes(file) && !file.startsWith('.');
    });

    filteredFiles.forEach((file, index) => {
        const filePath = path.join(dir, file);
        const stats = fs.statSync(filePath);
        
        // 2. Now isLast is calculated against the cleaned list
        const isLast = index === filteredFiles.length - 1;
        const marker = isLast ? '└── ' : '├── ';

        console.log(`${prefix}${marker}${file}`);

        if (stats.isDirectory()) {
            const newPrefix = prefix + (isLast ? '    ' : '│   ');
            printTree(filePath, newPrefix);
        }
    });
}

console.log('AuthCore Project Structure:');
printTree(process.cwd());
