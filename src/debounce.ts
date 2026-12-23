// oxlint-disable-next-line typescript/no-explicit-any -- any function is accepted, `unknown[]` would reject typed parameters
export default <T extends (...args: any[]) => void>(fn: T, delay: number) => {
    let timer: ReturnType<typeof setTimeout>;

    return (...args: Parameters<T>) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), delay);
    };
};