let runningTotal = 0;
let buffer = "0";
let previousOperator;
let resetBuffer = false;
const screen = document.querySelector('.screen');
function buttonClick(value) {
    if(value === '−') {
        value = '-';
    }
    if(isNaN(value)) {
        handleSymbol(value);

    }else {
        handleNumber(value);
    }
    screen.innerText = buffer;
}
function handleSymbol(symbol) {
    switch(symbol) {
        case 'C':
            buffer = "0";
            runningTotal = 0;
            previousOperator = null;
            resetBuffer = false;
            break;
        case '=':
            if(previousOperator === null) {
                return;
            }
            flushOperation(parseInt(buffer));
            buffer = String(runningTotal);
            previousOperator = null;
            resetBuffer = true;
            break;
        case '←':
            if(resetBuffer) {
                buffer = "0";
                resetBuffer = false;
            } else if(buffer.length === 1) {
                buffer = "0";
            } else {
                buffer = buffer.substring(0, buffer.length - 1);
            }  break;
        case '+':
        case '-':
        case '×':
        case '÷':
            handleMath(symbol);
            break;
              
    }
}
function handleMath(symbol) {
    if(resetBuffer) {
        // chaining after a result: keep runningTotal, just set the pending operator
        previousOperator = symbol;
        return;
    }
    const intbuffer = parseInt(buffer);
    if(runningTotal === 0) {
        runningTotal = intbuffer;
    } else {
        flushOperation(intbuffer);
    }
    previousOperator = symbol;
    buffer = String(runningTotal);
    resetBuffer = true;
}
function flushOperation(intbuffer) {
    if(previousOperator === '+') {
        runningTotal += intbuffer;
    } else if(previousOperator === '-') {
        runningTotal -= intbuffer;
    } else if(previousOperator === '×') {
        runningTotal *= intbuffer;
    } else if(previousOperator === '÷') {
        runningTotal /= intbuffer;
    }
}

function handleNumber(numberString) {
    if(resetBuffer) {
        buffer = numberString;
        resetBuffer = false;
        // starting a fresh number after a result with no pending operator
        if(previousOperator === null) {
            runningTotal = 0;
        }
    } else if(buffer === "0") {
        buffer = numberString;
    } else {
        buffer += numberString;
    }
}

function init() {
    document.querySelector('.calc-buttons').addEventListener('click', function(event) {
        buttonClick(event.target.innerText);
    })
}
init();
