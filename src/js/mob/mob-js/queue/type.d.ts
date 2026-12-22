export interface TickQueueData {
    state: string;
    componentId: string;
    moduleId: string;
    type: string;
}

export interface RepeaterTickQueueData {
    state: string;
    componentId: string;
    repeatId: string;
    type: string;
}

export interface InvalidateTickQueueData {
    state: string;
    componentId: string;
    invalidateId: string;
    type: string;
}
