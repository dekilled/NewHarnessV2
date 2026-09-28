const display = document.getElementById('display');

function appendToDisplay(value) {
    display.value += value;
}

function clearDisplay() {
    display.value = '';
}

function deleteLast() {
    display.value = display.value.slice(0, -1);
}

function calculate() {
    try {
        // Usando Function em vez de eval por ser levemente mais seguro e moderno
        display.value = new Function('return ' + display.value)();
    } catch (error) {
        display.value = 'Erro!';
        setTimeout(clearDisplay, 1500);
    }
}
