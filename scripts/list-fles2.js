const fs = require('fs');
const path = require('path');

function printTree(dir, prefix = '') {
    const allFiles = fs.readdirSync(dir);
    const filteredFiles = allFiles.filter(file => {
        const excludeList = ['node_modules', '.git', 'generated', 'dist', 'build', 'project-architecture'];
        return !excludeList.includes(file) && !file.startsWith('.');
    });

    filteredFiles.forEach((file, index) => {
        const filePath = path.join(dir, file);
        const stats = fs.statSync(filePath);
        const isDirectory = stats.isDirectory();

        // Use a simple slash as the marker
        const marker = '/ '; 
        
        // Append a slash to folder names for clarity
        const displayName = isDirectory ? `${file}/` : file;

        console.log(`${prefix}${marker}${displayName}`);

        if (isDirectory) {
            // Indent with spaces to align under the slash
            const newPrefix = prefix + '  '; 
            printTree(filePath, newPrefix);
        }
    });
}

console.log('AuthCore Project Structure:');
printTree(process.cwd());